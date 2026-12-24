import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Descriptions, Drawer, Form, Input, Popconfirm, Space, Tag, Typography } from 'antd';
import { CheckOutlined, ExportOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { fetchApi } from '../api.js';
import { assessFeedback, getMemoryFeedback, getSource, getWriteback, mutateSource, reassessFeedback, recordFeedback, withdrawFeedback } from './api.js';
import { bytes, labelFor, STATE_LABELS } from './model.js';
import {
  CASE_FIELDS, caseContent, caseDraft, caseValidation, feedbackError, FEEDBACK_TYPES, HANDLING_LABELS, markingLabel,
  isWritebackPending, MISSING_CONTEXT_TYPE_OPTIONS, REVIEW_FEEDBACK_REASON_OPTIONS, WRITEBACK_LABELS
} from './feedbackModel.js';
import './reviewMemory.css';

const { Text, Paragraph } = Typography;

const draftOrigins = { CODEX: '本地 Codex 草稿', PLATFORM: '平台 AI 草稿' };

function evidenceText(value) {
  if (Array.isArray(value)) return value.map(evidenceText).filter(Boolean).join('\n');
  if (value && typeof value === 'object') {
    const location = [value.filePath, value.startLine || value.lineStart].filter(Boolean).join(':');
    return [location, value.text || value.quote || value.description || value.summary || value.reason]
      .filter(Boolean).join(' · ') || JSON.stringify(value);
  }
  return value || '';
}

function OriginalEvidence({ detail, projectLabel }) {
  const item = detail.itemSnapshot || {};
  const check = item.factCheck;
  const verdict = check?.verdict || check?.status;
  const missing = [evidenceText(item.missingContext),
    ...detail.missingContextTypes.map(value => labelFor(MISSING_CONTEXT_TYPE_OPTIONS, value))].filter(Boolean);
  return <>
    <section className="memory-feedback-risk">
      <div className="memory-case-origin">
        <span><FolderOpenOutlined /> {projectLabel(String(detail.projectId))}</span>
        <span>任务 #{detail.taskId}</span>
        <a href={detail.taskUrl} target="_blank" rel="noreferrer">查看原任务 <ExportOutlined /></a>
      </div>
      <Typography.Title level={4}>{item.title || detail.riskTitle || '未命名风险'}</Typography.Title>
      <Paragraph type="secondary">{item.filePath || '未记录路径'}{item.startLine ? `:${item.startLine}` : ''}
        {detail.headSha && <Text code copyable={{ text: detail.headSha }} title={detail.headSha}>{detail.headSha.slice(0, 10)}</Text>}
      </Paragraph>
      {item.body && <Paragraph className="memory-feedback-text">{item.body}</Paragraph>}
      {check && <Paragraph>事实复核 · {{ CONTRADICTED: '有明确反证', KEEP: '未发现明确反证', NEEDS_CONTEXT: '需要更多上下文', SKIPPED: '已跳过', FAILED: '复核失败' }[verdict] || verdict}
        {' '}{check.reason || check.reasonCode || evidenceText(typeof check === 'string' ? check : '')}</Paragraph>}
      <details>
        <summary>原始证据与执行版本</summary>
        <Paragraph type="secondary">执行版本 {detail.executionId || '未记录'} · 提交 {detail.headSha || '未记录'}</Paragraph>
        {[item.anchorQuote, item.evidence, check?.evidence, item.contextSummary, item.suggestion].map((value, index) =>
          evidenceText(value) && <pre key={index} className="memory-plain-text">{evidenceText(value)}</pre>)}
      </details>
    </section>
    <section className="memory-feedback-risk">
      <Space wrap><Text strong>{FEEDBACK_TYPES[detail.feedbackType]} · 原反馈说明</Text>
        <Tag>{markingLabel(detail)}</Tag>
        {detail.reasonType && <Text type="secondary">{labelFor(REVIEW_FEEDBACK_REASON_OPTIONS, detail.reasonType)}</Text>}
      </Space>
      <div className="memory-feedback-text memory-top-space">{detail.reasonText || '未填写反馈说明，请回原任务核实。'}</div>
      {!!missing.length && <Alert type="warning" title="仍需核对的信息" description={missing.join('、')} />}
    </section>
  </>;
}

export default function MemoryFeedbackDrawer({
  projectId, projectLabel, feedbackId, onClose, onDirtyChange, onBusyChange, onSaved
}) {
  const [detail, setDetail] = useState(null);
  const [source, setSource] = useState(null);
  const [legacyPolicies, setLegacyPolicies] = useState([]);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [supplement, setSupplement] = useState('');
  const unsaved = dirty || !!supplement.trim();
  const [error, setError] = useState(null);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [needsCompare, setNeedsCompare] = useState(false);
  const [compared, setCompared] = useState(false);
  const [job, setJob] = useState(null);
  const [pollCycle, setPollCycle] = useState(0);
  const [pollStopped, setPollStopped] = useState(false);
  const [pollError, setPollError] = useState(null);
  const [progressError, setProgressError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const draftRef = useRef(null);
  const hydratePendingCase = useRef(false);
  const submittedHere = useRef(false);
  const mounted = useRef(true);
  draftRef.current = dirty || submittedHere.current ? draft : null;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { onDirtyChange?.(unsaved); }, [unsaved, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy ? 'save' : null); }, [busy, onBusyChange]);
  useEffect(() => () => { onDirtyChange?.(false); onBusyChange?.(null); }, [onDirtyChange, onBusyChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const data = await getMemoryFeedback(projectId, feedbackId, controller.signal);
        const [current, writeback, policies] = await Promise.all([
          data.memorySourceId ? getSource(projectId, data.memorySourceId, controller.signal) : null,
          data.writebackId ? getWriteback(projectId, data.writebackId, controller.signal) : null,
          data.status === 'CONVERTED' ? fetchApi(`/api/projects/${projectId}/review-policies`, { signal: controller.signal }) : []
        ]);
        if (controller.signal.aborted) return;
        setDetail(data);
        setSource(current);
        setLegacyPolicies((Array.isArray(policies) ? policies : policies?.items || []).filter((item) => item.sourceFeedbackId === data.id));
        setJob(writeback);
        setConflict(false);
        setProgressError('');
        if (current || writeback?.state === 'FAILED') setEditing(true);
        if (hydratePendingCase.current && current && writeback?.state === 'SUCCEEDED') {
          setDraft(caseDraft(data, current));
          hydratePendingCase.current = false;
          setNeedsCompare(false);
          submittedHere.current = false;
        } else if (draftRef.current) { setNeedsCompare(true); setCompared(false); }
        else {
          setDraft(caseDraft(data, current));
          setNeedsCompare(false);
          hydratePendingCase.current = !current && isWritebackPending(writeback?.state);
        }
        setPollCycle((value) => value + 1);
      } catch (err) {
        if (!controller.signal.aborted) setError(feedbackError(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [projectId, feedbackId, refresh]);

  const jobId = job?.id;
  const stage = detail?.assessment?.state;
  const digest = detail?.feedbackDigest;
  useEffect(() => {
    if (loading || busy || source || isWritebackPending(job?.state) || !['QUEUED', 'RUNNING'].includes(stage)) return undefined;
    const controller = new AbortController();
    const interval = 3000;
    let timer;
    const poll = async () => {
      try {
        const data = await getMemoryFeedback(projectId, feedbackId, controller.signal);
        if (controller.signal.aborted) return;
        if (data.feedbackDigest !== digest || !data.findingAvailable || data.memorySourceId || (data.writebackId && data.writebackId !== jobId)) {
          setConflict(true);
          setProgressError('原反馈已变化，请刷新版本后查看。');
          return;
        }
        setDetail(current => ({ ...current, assessment: data.assessment }));
        setProgressError('');
        if (data.assessment?.state === 'CANDIDATE') setPreview(true);
      } catch (err) {
        if (!controller.signal.aborted) setProgressError('进度刷新失败，稍后重试');
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, interval);
    };
    timer = window.setTimeout(poll, interval);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [projectId, feedbackId, stage, digest, busy, source, loading, jobId, job?.state]);
  const pending = isWritebackPending(job?.state);
  useEffect(() => {
    if (!jobId || !pending) return undefined;
    const controller = new AbortController();
    const deadline = Date.now() + 30000;
    let timer;
    const stopTimer = window.setTimeout(() => {
      controller.abort();
      window.clearTimeout(timer);
      setPollStopped(true);
    }, 30000);
    setPollStopped(false);
    setPollError(null);
    const poll = async () => {
      try {
        const next = await getWriteback(projectId, jobId, controller.signal);
        if (controller.signal.aborted) return;
        setJob(next);
        if (!isWritebackPending(next.state)) {
          window.clearTimeout(stopTimer);
          if (next.state === 'SUCCEEDED') hydratePendingCase.current = true;
          else if (submittedHere.current) setDirty(true);
          onSaved?.();
          // Reload persisted digest/version and source while preserving the user's inputs.
          setRefresh((value) => value + 1);
          return;
        }
        if (Date.now() < deadline) timer = window.setTimeout(poll, 2000);
      } catch (err) {
        if (!controller.signal.aborted) {
          window.clearTimeout(stopTimer);
          setPollError(`状态查询失败；回写结果未知。${feedbackError(err)}`);
          setPollStopped(true);
        }
      }
    };
    timer = window.setTimeout(poll, 2000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(stopTimer);
    };
  }, [projectId, jobId, pending, pollCycle, onSaved]);

  const change = (value) => {
    hydratePendingCase.current = false;
    setDraft(value);
    setDirty(true);
    setError(null);
  };
  const submit = async () => {
    setValidationAttempted(true);
    const validation = caseValidation(draft);
    if (validation) { setError(validation); return; }
    setBusy(true);
    setError(null);
    try {
      const payload = Object.fromEntries(
        ['title', 'targetType', 'issueType', 'pathGlobs', 'keywords', ...CASE_FIELDS.map(([key]) => key)]
          .map((key) => [key, typeof draft[key] === 'string' ? draft[key].trim() : draft[key]])
      );
      const next = await mutateSource(projectId, `feedbacks/${feedbackId}/confirm`, 'POST', {
        ...payload,
        expectedFeedbackDigest: detail.feedbackDigest,
        retryWritebackId: job?.state === 'FAILED' ? job.id : undefined,
        expectedSourceVersion: detail.sourceVersion
      });
      if (!mounted.current) return;
      submittedHere.current = true;
      hydratePendingCase.current = next.state === 'SUCCEEDED' || isWritebackPending(next.state);
      setJob(next);
      setDirty(['FAILED', 'CANCELLED_STALE_SOURCE'].includes(next.state));
      setPollCycle((value) => value + 1);
      onSaved?.();
      // Keep the submitted digest on unknown outcomes for an idempotent retry.
      // A known response can safely refresh current versions, including PENDING -> VALID.
      setRefresh((value) => value + 1);
    } catch (err) {
      if (!mounted.current) return;
      setError(feedbackError(err));
      if (err.status === 409) setConflict(true);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const act = async (action) => {
    setBusy(true);
    setError(null);
    try {
      if (action === 'assess') {
        const assessment = await assessFeedback(projectId, feedbackId, digest);
        setDetail(current => ({ ...current, assessment }));
        setPreview(assessment.state === 'CANDIDATE');
      } else if (action === 'supplement') {
        await reassessFeedback(projectId, feedbackId, digest, supplement.trim());
        setSupplement('');
        const current = await getMemoryFeedback(projectId, feedbackId);
        if (current.memorySourceId || !current.findingAvailable || current.handlingState !== 'PENDING') {
          setConflict(true);
        } else {
          setDetail(current);
          setPreview(current.assessment?.state === 'CANDIDATE');
        }
        onSaved?.();
      } else {
        if (action === 'withdraw') await withdrawFeedback(feedbackId, digest);
        else await recordFeedback(projectId, feedbackId, digest, action === 'record');
        submittedHere.current = false;
        setEditing(false);
        setDirty(false);
        setPreview(false);
        setSupplement('');
        setDraft(null);
        setNeedsCompare(false);
        setRefresh(value => value + 1);
        onSaved?.();
      }
    } catch (err) {
      setError(feedbackError(err));
      if (err.status === 409) setConflict(true);
    } finally {
      setBusy(false);
    }
  };

  const recorded = detail?.handlingState === 'RECORD_ONLY';
  const blocked = !detail?.findingAvailable || detail?.feedbackType !== 'FALSE_POSITIVE'
    || !['PENDING', 'VALID'].includes(detail?.status) || source?.state === 'DELETED' || recorded;
  const candidate = stage === 'CANDIDATE' && !source && detail?.findingAvailable && detail.assessment.result;
  const origin = draftOrigins[detail?.assessment?.draftOrigin] || '历史候选';
  const locked = loading || busy || conflict;
  const cannotSubmit = locked || !draft || (needsCompare && !compared) || pending || !!supplement.trim();
  const contentBytes = draft && editing && !blocked ? bytes(caseContent(draft)) : 0;
  const drawerTitle = <Space>审查反馈 #{feedbackId}{detail && <Tag>{HANDLING_LABELS[detail.handlingState]}</Tag>}</Space>;
  const adopt = () => {
    const original = caseDraft(detail, null);
    change({ ...draft, title: detail.assessment.draftTitle || draft.title,
      ...Object.fromEntries(CASE_FIELDS.map(([key]) => [key, original[key]])) });
    setPreview(false);
  };
  const remaining = Math.max(0, 4000 - (detail?.reasonText ? detail.reasonText.length + 1 : 0));
  return (
    <Drawer
      open title={drawerTitle} size="min(640px, 100vw)" className="memory-source-drawer memory-feedback-drawer"
      closable={{ placement: 'end', disabled: busy }} styles={{ wrapper: { maxWidth: '100vw', minWidth: 0 } }}
      onClose={onClose} mask={{ closable: !busy }} keyboard={!busy}
      footer={
        <div className="memory-case-footer">
          {contentBytes >= 3600 && <Text role="status" type={contentBytes > 4000 ? 'danger' : 'warning'}>
            {contentBytes > 4000 ? '超出 ' + (contentBytes - 4000) + ' 字节' : contentBytes + ' / 4000 字节'}
          </Text>}
          {(conflict || needsCompare || error) && <Button disabled={busy || loading} onClick={() => setRefresh((value) => value + 1)}>刷新版本并对照（保留输入）</Button>}
          <Button disabled={busy} onClick={onClose}>{unsaved ? '取消' : '关闭'}</Button>
          {editing && !blocked && !pending && <Button type="primary" icon={<CheckOutlined />} disabled={cannotSubmit}
            onClick={submit}>{job?.state === 'FAILED' ? '确认并重试写入' : source ? '确认更新案例' : '确认沉淀案例'}</Button>}
        </div>
      }
    >
      {loading && <Paragraph role="status">正在加载反馈与案例…</Paragraph>}
      {detail && <OriginalEvidence detail={detail} projectLabel={projectLabel} />}
      {error && <Alert type="error" showIcon title={error} />}
      {progressError && <Alert type="warning" title={progressError} action={<Button onClick={() => setRefresh(value => value + 1)}>刷新版本</Button>} />}
      {conflict && <Alert type="warning" title="当前输入已保留。请刷新最新反馈和案例，核对差异后重新确认。" />}
      {job && (job.state === 'SUCCEEDED' || pending ? (
        <Space wrap role="status" className="memory-top-space">
          <Tag color={pending ? 'processing' : 'success'}>{WRITEBACK_LABELS[job.state]}</Tag>
          <Text type="secondary">{pending ? '关闭后可重新查看结果' : source ? `当前案例：${STATE_LABELS[source.state] || source.state}` : '正在读取案例状态'}</Text>
        </Space>
      ) : (
        <Alert showIcon type="warning" title={job.state === 'FAILED' && source?.state === 'PUBLISHED' ? '更新失败，原案例仍已发布' : WRITEBACK_LABELS[job.state] || job.state}
          description={job.lastErrorCode ? feedbackError(job.lastErrorCode) : '请核对案例当前状态。'} />
      ))}
      {pollError && <Alert type="warning" title={pollError} />}
      {submittedHere.current && ['FAILED', 'CANCELLED_STALE_SOURCE'].includes(job?.state) && <Alert type="warning"
        title="本次案例未生效，输入仍保留在当前窗口。" description="请核对反馈和案例内容后重新确认。关闭后需重新整理尚未写入来源的内容。" />}
      {pending && pollStopped && <Alert type="info" title="本次状态查询已停止，回写仍由服务端处理。"
        action={<Button onClick={() => setPollCycle((value) => value + 1)}>重新查询状态</Button>} />}
      {detail && (
        <>
          {detail.status === 'CONVERTED' && <Paragraph type="secondary">
            <Text>此反馈已转为旧项目策略，不重复生成记忆案例。</Text>
            {legacyPolicies.length > 0 && <><br />{legacyPolicies.map((item) => `#${item.id} ${item.title}`).join('、')}</>}
          </Paragraph>}
          {blocked && !recorded && detail.feedbackType === 'FALSE_POSITIVE' && detail.status !== 'CONVERTED' && <Alert type="warning" title="当前反馈不能确认案例"
            description={!detail.findingAvailable ? '原 finding 已不存在或发生变化。' : source?.state === 'DELETED' ? '来源已删除，不能重新确认恢复。' : '仅待分析或有效的误报反馈可确认；已撤回或信息不足的反馈不能直接发布。'} />}
          {detail.feedbackType === 'FALSE_POSITIVE' && !['IGNORED', 'CONVERTED'].includes(detail.status) && <>
            <div className="memory-case-heading">
              <Text strong>{source || pending ? '来源反馈' : '处理决定'}</Text>
              <Popconfirm title="确认撤回误报？" description="将停用同源案例，取消在途写入并放弃未保存编辑。原审查结论保持不变。"
                okText="撤回误报" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => act('withdraw')}>
                <Button type="link" danger disabled={locked}>撤回误报</Button>
              </Popconfirm>
            </div>
            {recorded ? <>
              <Paragraph>误报依据仍可供同分支复核。重新处理后可以继续整理案例。</Paragraph>
              <Button disabled={locked || !detail.findingAvailable} onClick={() => act('reopen')}>重新处理</Button>
              {!detail.findingAvailable && <Text type="warning"> 原执行版本已变化，请回原任务核实。</Text>}
            </> : !blocked && !source && !pending && <>
              <Paragraph type="secondary">仅本次成立可选择仅记录。能明确适用条件和例外时，再整理为本项目案例。</Paragraph>
              <Space wrap>
                <Popconfirm title="仅保留这条误报记录？" description="保留原依据和已有草稿，放弃未保存编辑。之后可重新处理。"
                  okText="仅记录" cancelText="取消" onConfirm={() => act('record')}>
                  <Button disabled={locked}>仅记录，不沉淀</Button>
                </Popconfirm>
                {!editing && <Button type="primary" disabled={locked} onClick={() => setEditing(true)}>
                  {candidate ? '核对草稿' : '整理案例'}
                </Button>}
                {!editing && candidate && <Text type="secondary">{origin}</Text>}
              </Space>
            </>}
          </>}
          {!blocked && editing && needsCompare && <Checkbox className="memory-top-space" checked={compared} disabled={loading || busy || pending}
            onChange={(event) => setCompared(event.target.checked)}>
            已核对最新反馈及案例，保留当前输入作为本次确认内容
          </Checkbox>}
          {draft && editing && !blocked && !pending && <>
            <div className="memory-case-heading">
              <Text strong>{source ? '已保存的案例' : '案例内容'}</Text>
              {candidate && <Tag color="blue">{origin}</Tag>}
            </div>
            {source?.state === 'DISABLED' && <Alert type="warning" title="当前案例已停用，确认更新会重新发布。"/>}
            {!source && (candidate ? <>
              <Button type="link" onClick={() => setPreview(value => !value)}>{preview ? '收起原稿' : '查看原稿'}</Button>
              {preview && <section className="memory-draft-preview">
                <Text strong>{detail.assessment.draftTitle || '核对草稿'}</Text>
                <Paragraph type="secondary">{candidate.reason}</Paragraph>
                <dl className="memory-candidate-fields">{CASE_FIELDS.map(([key, label]) =>
                  <div key={key}><dt>{label}</dt><dd>{candidate[key] || '未提供'}</dd></div>)}</dl>
                <Popconfirm title="采用这份草稿？" description="将替换当前五段案例内容。草稿有标题时一并替换标题。"
                  okText="采用" cancelText="取消" onConfirm={adopt}>
                  <Button disabled={locked}>采用草稿</Button>
                </Popconfirm>
              </section>}
            </> : stage === 'NO_CANDIDATE' ? <div className="memory-assessment-supplement">
              <Alert type="warning" title={{ INSUFFICIENT_EVIDENCE: '证据不足', ONE_OFF: '仅本次适用', ALREADY_COVERED: '已有案例覆盖' }[detail.assessment.result?.noCandidateReason] || '未生成草稿'}
                description={detail.assessment.result?.reason} />
              <Text type="secondary">可以手工整理或回原任务补证。补充并重评会追加到原反馈，打标来源改为人工，保留当前案例输入。</Text>
              <Input.TextArea aria-label="补充误报依据" placeholder="补充代码位置、调用条件或业务约定" disabled={locked || !remaining}
                maxLength={remaining} value={supplement} onChange={event => setSupplement(event.target.value)} />
              <Button disabled={locked || !supplement.trim() || !remaining} onClick={() => act('supplement')}>保存补充依据并重新整理</Button>
            </div> : ['QUEUED', 'RUNNING'].includes(stage) ?
              <Alert type="info" showIcon title={stage === 'RUNNING' ? '平台正在整理草稿' : '已排队等待整理'}
                description="可以继续手填。草稿生成后先预览，采用后才替换输入。" /> :
              <div className="memory-assessment-supplement">
                {stage === 'FAILED' && <Alert type="warning" title="整理失败，可重试或直接手填" description={detail.assessment.error} />}
                <Text type="secondary">平台 AI 只根据已有材料起草，不重新读取仓库。请核实项目约定后再确认。</Text>
                <Button disabled={locked} onClick={() => act('assess')}>{stage === 'FAILED' ? '重试 AI 辅助整理' : 'AI 辅助整理'}</Button>
              </div>)}
            <Form layout="vertical" disabled={busy || loading || pending} className="memory-case-form">
              <Form.Item label="案例标题" required validateStatus={validationAttempted && !draft.title.trim() ? 'error' : undefined}
                help={validationAttempted && !draft.title.trim() ? '请填写案例标题。' : undefined}>
                <Input aria-label="案例标题" maxLength={255} value={draft.title}
                  onChange={(event) => change({ ...draft, title: event.target.value })} />
              </Form.Item>
              <Form.Item label="误判原因" required
                validateStatus={validationAttempted && !draft.misjudgmentCause.trim() ? 'error' : undefined}
                help={validationAttempted && !draft.misjudgmentCause.trim() ? '请填写误判原因。' : undefined}>
                <Input.TextArea aria-label="误判原因" value={draft.misjudgmentCause} maxLength={4000}
                  autoSize={{ minRows: 4, maxRows: 10 }} placeholder="说明为什么这条风险是误判，可补充已有兜底、项目约定或相关证据。"
                  onChange={(event) => change({ ...draft, misjudgmentCause: event.target.value })} />
              </Form.Item>
              <Form.Item label={<>正确判断方法<Text type="secondary">选填</Text></>}>
                <Input.TextArea aria-label="正确判断方法" value={draft.correctApproach} maxLength={4000}
                  autoSize={{ minRows: 3, maxRows: 10 }} placeholder="下次遇到类似改动时，应先检查什么，再做判断？"
                  onChange={(event) => change({ ...draft, correctApproach: event.target.value })} />
              </Form.Item>
              <details>
                <summary>补充信息<Text type="secondary">选填</Text></summary>
                {CASE_FIELDS.filter(([key]) => !['misjudgmentCause', 'correctApproach'].includes(key)).map(([key, label]) => (
                  <Form.Item label={label} key={key}>
                    <Input.TextArea aria-label={label} value={draft[key]} maxLength={4000} autoSize={{ minRows: 2, maxRows: 8 }}
                      onChange={(event) => change({ ...draft, [key]: event.target.value })} />
                  </Form.Item>
                ))}
              </details>
            </Form>
          </>}
          {(source || needsCompare) && <details className="memory-usage-notes" open={needsCompare || undefined}>
            <summary>当前案例与版本</summary>
            <Descriptions column={1} size="small" className="memory-top-space" items={[
              { key: 'source', label: '案例来源', children: source ? `#${source.id} · v${source.version} · ${STATE_LABELS[source.state] || source.state}` : '尚未生成案例' },
              { key: 'task', label: '关联任务', children: <a href={`/tasks/${detail.taskId}`} target="_blank" rel="noreferrer">查看任务 #{detail.taskId}</a> }
            ]} />
            {source?.entries?.map((entry) => <div key={entry.id}>
              <Text strong>当前案例正文 · v{source.version}</Text>
              <pre className="memory-plain-text">{entry.content}</pre>
            </div>)}
            <Paragraph type="secondary">反馈独立保存，关闭不会撤销。案例仅供后续查证；使用时仍需本次代码证据，并受项目开关、范围和预算约束。</Paragraph>
          </details>}
        </>
      )}
    </Drawer>
  );
}
