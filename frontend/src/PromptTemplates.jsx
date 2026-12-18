import React, { useEffect, useState } from 'react';
import { Alert, Button, Drawer, Input, Select, Space, Spin, Tag, Typography, message } from 'antd';
import { fetchApi } from './api.js';
import './promptTemplates.css';

const root = '/api/code-quality-reviews/prompt-templates';
const menus = [
  ['profile', 'Profile 审查重点', '按项目约定确定报告范围'],
  ['general', '通用审查原则', '所有 Agent 审查共用的判断依据'],
  ['file', '文件审查规则', '按文件路径匹配检查清单，未匹配时使用默认规则'],
  ['evidence', '高风险证据核验', '明确需要举证的前提和后果'],
  ['fact', '事实复核', '仅用于复核已有发现，独立于首审'],
  ['platform', '平台内置指令', '工具权限、取证范围、证据要求与输出协议由平台维护'],
  ['severity', '评级规则', '当前三档评级条件由全局设置管理']
];
const modes = [
  { value: 'AUTO', label: '跟随当前运行模式' },
  { value: 'STANDARD_AGENT', label: '普通 Agent' },
  { value: 'CONTEXT', label: '上下文审查' },
  { value: 'CONTEXT_ANCHORS', label: '上下文审查与候选定位' }
];

function Block({ title, text, open = false }) {
  if (!text) return null;
  return <details open={open}><summary>{title}</summary><pre>{text}</pre></details>;
}

function Preview({ profile, dirty, draftKey, draftText, projects, patterns, close }) {
  const [project, setProject] = useState(null);
  const [paths, setPaths] = useState(() => {
    if (!draftKey.startsWith('file.')) return 'src/Service.java';
    const pattern = patterns.find(p => 'file.' + p.key === draftKey)?.pattern;
    return pattern?.replace('**/', 'src/').replace(/\{([^,}]+)[^}]*\}/, '$1').replaceAll('*', 'Sample')
      || 'src/Example.unknown';
  });
  const [mode, setMode] = useState('AUTO');
  const [draft, setDraft] = useState(dirty);
  const [legacy, setLegacy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setResult(null);
    const timer = setTimeout(() => {
      fetchApi(root + '/preview', {
        method: 'POST', signal: controller.signal,
        body: JSON.stringify({
          projectId: project || null, profileCode: profile?.profileCode, mode, legacy,
          paths: paths.split('\n').map(path => path.trim()).filter(Boolean),
          ...(draft && dirty ? { draftKey, draftText } : {})
        })
      }).then(data => { if (!controller.signal.aborted) setResult(data); })
        .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [project, profile?.profileCode, paths, mode, legacy, draft, dirty, draftKey, draftText]);

  return <Drawer open title="最终 Prompt 预览" size="large" onClose={close}>
    <div className="prompt-panel">
      <Select showSearch optionFilterProp="label" aria-label="模拟项目" value={project || 0} onChange={setProject}
        options={[{ value: 0, label: '使用当前 Profile，不指定项目' }, ...projects.map(p => ({
          value: p.id, label: p.name + ' · ' + (p.profileCode || '未绑定')
        }))]} />
      <Input.TextArea aria-label="示例相对路径" placeholder="每行一个相对路径，最多 10 个" rows={3}
        value={paths} onChange={e => setPaths(e.target.value)} />
      <Space wrap>
        <Select aria-label="运行模式" value={mode} options={modes} onChange={setMode} />
        <Select aria-label="评级协议" value={legacy} onChange={setLegacy}
          options={[{ value: false, label: '三档评级' }, { value: true, label: '旧评级协议' }]} />
        <Select aria-label="预览版本" value={draft && dirty ? 'draft' : 'saved'} onChange={v => setDraft(v === 'draft')}
          options={[{ value: 'saved', label: '已保存配置' }, { value: 'draft', label: '当前草稿', disabled: !dirty }]} />
      </Space>
      <Typography.Text type="secondary">按单个示例分组模拟，不读取仓库或调用模型。实际分组、Diff、记忆与工具结果由运行时决定。</Typography.Text>
      {error ? <Alert type="error" title={error} /> : !result ? <Spin /> : <>
        <Space wrap>
          <Tag color="blue">{result.profileCode || '未绑定 Profile'}</Tag>
          <Tag>{modes.find(item => item.value === result.mode)?.label}</Tag>
          <Tag>{result.severityPolicy ? '评级 v' + result.severityPolicy.version : '旧评级'}</Tag>
          {result.projectPolicyTruncated && <Tag color="orange">项目策略已裁剪</Tag>}
          {result.summary.promptTruncated && <Tag color="orange">清单已裁剪</Tag>}
        </Space>
        {!!project && !result.profileCode && <Alert type="warning" title="此项目未绑定 Profile，仅模拟空审查重点。实际派发前需先完成绑定。" />}
        {draft && dirty && draftKey.startsWith('file.') && !result.summary.files.some(file => 'file.' + file.ruleKey === draftKey)
          && <Alert type="warning" title="当前路径摘要中没有这条草稿规则，请核对示例路径。" />}
        {result.summary.files.map(file => <div key={file.path}><Tag>{file.ruleKey || '无规则'}</Tag>
          {file.path} {file.fallback && ' · 默认回退'} {file.reason && ' · ' + file.reason}</div>)}
        {result.summary.filesTruncated && <Alert type="info" title="部分路径摘要已省略" />}
        <Block title="已保存的修订号（未列出项使用默认值，草稿仅供模拟）" text={JSON.stringify(result.revisions, null, 2)} />
        <Block title="Profile 审查重点" text={result.profile} />
        <Block title="项目策略" text={result.projectPolicy} />
        <Block title="文件审查规则" text={result.checklist} />
        <Block title="平台指令与评级依据" text={result.platform} />
        <Block title="合并后的首审系统指令" text={result.system} open />
        <Block title="事实复核 · 独立调用" text={result.fact || '此模式不执行分组事实复核'} />
      </>}
    </div>
  </Drawer>;
}

export function Diff({ before, after }) {
  const old = before.split('\n');
  const next = after.split('\n');
  let start = 0;
  while (start < old.length && old[start] === next[start]) start++;
  let tail = 0;
  while (tail < Math.min(old.length, next.length) - start && old.at(-1 - tail) === next.at(-1 - tail)) tail++;
  if (before === after) return <Typography.Text type="secondary">内容一致</Typography.Text>;
  return <pre className="prompt-diff">
    {old.slice(0, start).map((s, i) => <span key={i}>  {s}{'\n'}</span>)}
    {old.slice(start, old.length - tail).map((s, i) => <del key={i}>− {s}{'\n'}</del>)}
    {next.slice(start, next.length - tail).map((s, i) => <ins key={i}>+ {s}{'\n'}</ins>)}
    {old.slice(old.length - tail).map((s, i) => <span key={i}>  {s}{'\n'}</span>)}
  </pre>;
}

export function TemplateHistory({ name, current, defaultText, restore, disabled }) {
  const [history, setHistory] = useState(null);
  const [version, setVersion] = useState('default');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const choices = [...(defaultText != null ? [{ revision: 'default', body: defaultText }] : []), ...(history || [])];
  const selected = choices.find(v => v.revision === version);
  const display = text => name === 'severity' ? JSON.stringify(JSON.parse(text), null, 2) : text;
  async function load() {
    setLoading(true);
    setError('');
    try {
      const list = await fetchApi(root + '/' + encodeURIComponent(name) + '/history');
      setHistory(list);
      setVersion(defaultText != null ? 'default' : list[0]?.revision);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  return <>
    <Button disabled={disabled} loading={loading} onClick={load}>历史版本与差异</Button>
    {error && <Alert type="error" title={error} />}
    {history && <Drawer title="版本对比" open size="large" onClose={() => setHistory(null)}>
      <div className="prompt-panel">
        {choices.length ? <>
          <Select aria-label="选择对比版本" value={version} onChange={setVersion}
            options={choices.map(v => ({ value: v.revision, label: v.revision === 'default' ? '内置默认'
              : (v.revision === 0 ? '首次保存前' : '修订 ' + v.revision) + (v.updatedAt ? ' · ' + v.updatedAt.replace('T', ' ') : '') }))} />
          <Typography.Text type="secondary">红色为所选版本的旧段落，绿色为当前编辑内容。恢复后需保存才能生效。</Typography.Text>
          {selected && <>
            <Diff before={display(selected.body)} after={display(current)} />
            <Button type="primary" disabled={disabled || !selected.body.trim() || display(selected.body) === display(current)}
              onClick={() => { restore(selected.body); setHistory(null); }}>恢复所选版本到草稿</Button>
          </>}
        </> : '暂无已保存的历史版本'}
      </div>
    </Drawer>}
  </>;
}

export function RunPrompts({ review, runId }) {
  const [snapshot, setSnapshot] = useState();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ taskId: review.taskId, reviewKey: review.reviewKey });
      setSnapshot(await fetchApi(root + '/runs/' + runId + '?' + query));
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  return <>
    <Button size="small" onClick={load} loading={loading}>查看本次审查模板</Button>
    {error && <Alert type="error" title={error} />}
    {snapshot !== undefined && <Drawer open title="当次审查指令" size="large" onClose={() => setSnapshot(undefined)}>
      {!snapshot ? '本次未记录模板原文，可查看已有平台指令与摘要。' : <div className="prompt-panel">
        <Space wrap><Tag>运行 #{runId}</Tag><Tag>{snapshot.templateId}</Tag>
          {snapshot.claimAttempt && <Tag>领取 {snapshot.claimAttempt}</Tag>}
          {snapshot.severityVersion && <Tag>评级 v{snapshot.severityVersion}</Tag>}
          {snapshot.catalogVersion && <Tag title={snapshot.catalogVersion}>目录 {snapshot.catalogVersion.slice(0, 12)}</Tag>}
        </Space>
        {snapshot.catalogMismatch && <Alert type="warning" title="目录版本不匹配，无法核验分组指令" />}
        {snapshot.limited && <Alert type="warning" title="部分分组超出回放存储上限，仅保留摘要" />}
        <Block title={'派发时的 Profile · ' + (snapshot.profileCode || '未绑定')} text={snapshot.profile} />
        <Block title="模板修订（未列出项使用当时默认值）" text={JSON.stringify(snapshot.revisions, null, 2)} />
        {!snapshot.groups.length && '暂无可核验的完成记录。'}
        {snapshot.groups.map(group => <section key={group.groupId}>
          <strong>分组 {group.groupId}</strong> {group.rules?.join('、')} {group.truncated && ' · 已裁剪'} {group.filesTruncated && ' · 仅列部分命中项'}
          {group.verified ? <>
            <Block title={'首审系统指令 · ' + group.sha256.slice(0, 12)} text={group.system} />
            {Object.entries(group.passes).map(([pass, state]) => <div key={pass}>
              第 {pass} 遍 · 事实复核 {{ VERIFIED: '已核验指令', NOT_GROUPED: '此模式未启用', NO_NEW_FINDINGS: '无新增发现',
                TOKEN_BUDGET: '超出上下文预算', TIME_BUDGET: '超出时间预算', MISSING_DIFF: '缺少 Diff', SKIPPED: '跳过' }[state] || state}
            </div>)}
          </> : <div>未记录原文或指令摘要不一致 {group.sha256?.slice(0, 12)}</div>}
        </section>)}
        <Block title="事实复核指令" text={snapshot.fact} />
      </div>}
    </Drawer>}
  </>;
}

export default function PromptTemplates({ children, profile, profileDirty, editProfile, openSeverity, onDirty, onClean, profileSaving }) {
  const [messageApi, holder] = message.useMessage();
  const [draftBody, setDraftBody] = useState(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [menu, setMenu] = useState('profile');
  const [rule, setRule] = useState('java');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [platform, setPlatform] = useState(null);
  const [mode, setMode] = useState('AUTO');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    fetchApi(root).then(value => { if (active) { setData(value); setConflict(false); } })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [reload]);
  useEffect(() => {
    if (!['platform', 'severity'].includes(menu)) return;
    let active = true;
    setPlatform(null);
    fetchApi(root + '/preview', { method: 'POST', body: JSON.stringify({ mode, paths: ['sample.java'] }) })
      .then(value => { if (active) setPlatform(value); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [mode, menu, reload]);
  const key = menu === 'file' ? 'file.' + rule : menu;
  const token = 'profile-settings:templates';
  const body = draftBody ?? data?.templates[key] ?? '';
  const dirty = draftBody != null && draftBody !== data?.templates[key];
  const version = data?.versions[key];
  const locked = profileDirty || dirty || saving || profileSaving;
  useEffect(() => {
    if (draftBody != null && !dirty) {
      setDraftBody(null);
      onClean(token);
    }
  }, [draftBody, dirty, onClean]);
  function change(value) {
    const changed = value !== data.templates[key];
    setDraftBody(changed ? value : null);
    if (changed) onDirty(token);
    else onClean(token);
  }
  async function save() {
    setSaving(true);
    try {
      await fetchApi(root + '/' + key, { method: 'PUT', body: JSON.stringify({ revision: version.revision, body }) });
      const latest = await fetchApi(root);
      setData(latest);
      setDraftBody(null);
      onClean(token);
      setError('');
      setConflict(false);
      messageApi.success('已保存，新派发的审查使用本次配置');
    } catch (e) { setError(e.message); setConflict(e.status === 409); }
    finally { setSaving(false); }
  }
  const bound = data?.projects.filter(p => p.profileCode === profile?.profileCode) || [];
  const [, title, description] = menus.find(([id]) => id === menu);
  return <div className="prompt-layout">
    {holder}
    <nav aria-label="审查模板">{menus.map(([id, label]) =>
      <Button key={id} type={menu === id ? 'primary' : 'text'} disabled={locked}
        onClick={() => { setMenu(id); setDraftBody(null); if (data) { setError(''); setConflict(false); } }}>{label}</Button>)}</nav>
    <div className="prompt-panel">
      <div className="prompt-heading">
        <div><Typography.Title level={4}>{title}</Typography.Title><Typography.Text type="secondary">{description}</Typography.Text></div>
        <Button disabled={!data} onClick={() => setShowPreview(true)}>最终 Prompt 预览</Button>
      </div>
      {error && <Alert type="error" title={error} action={<Button onClick={() => { setError(''); setReload(n => n + 1); }}>{conflict ? '载入最新版本并保留草稿' : '重新加载'}</Button>} />}
      {menu === 'profile' ? <>
        {data && profile && <details><summary>当前绑定 {bound.length} 个项目，保存后影响这些项目新派发的审查</summary>
          <Space wrap>{bound.map(p => <Tag key={p.id}>{p.name}</Tag>)}</Space></details>}
        {children}
        {profile && data && <Space wrap>
          <TemplateHistory key={profile.profileCode} name={'profile.' + profile.profileCode} current={profile.reviewInstructions || ''}
            defaultText={data.defaults[profile.profileCode]} disabled={profileSaving} restore={v => editProfile('reviewInstructions', v)} />
          <Typography.Text type="secondary">{profile.updatedAt ? '上次修改 ' + profile.updatedAt.replace('T', ' ') : '暂无修改时间'}</Typography.Text>
        {data?.defaults[profile?.profileCode] != null && <Button disabled={profileSaving || profile.reviewInstructions === data.defaults[profile.profileCode]}
          onClick={() => editProfile('reviewInstructions', data.defaults[profile.profileCode])}>恢复默认审查重点到草稿</Button>}
        </Space>}
      </> : menu === 'platform' || menu === 'severity' ? <>
        {menu === 'platform' ? <Select value={mode} aria-label="平台运行模式" options={modes} onChange={setMode} />
          : <Button onClick={openSeverity}>前往评级规则编辑</Button>}
        {menu === 'platform' && <Typography.Text type="secondary">此处展示通用原则、证据核验、评级规则与固定协议的组合。可编辑部分请在对应模板中修改。</Typography.Text>}
        {platform && <pre>{menu === 'platform' ? platform.platform : Object.entries(platform.severityPolicy.rules)
          .map(([level, body]) => level + ' · ' + body).join('\n\n')}</pre>}
      </> : data ? <>
        {menu === 'file' && <>
          <Select showSearch aria-label="文件规则" value={rule} disabled={locked} onChange={value => { setRule(value); setDraftBody(null); setError(''); setConflict(false); }}
            options={Object.keys(data.templates).filter(k => k.startsWith('file.')).sort().map(k => ({ value: k.slice(5), label: k.slice(5) }))} />
          <Space wrap>{data.patterns.filter(p => p.key === rule).map(p => <Tag key={p.pattern}>{p.pattern}</Tag>)}
            {rule === 'default' && '未命中专用规则时使用'}{rule === 'objc' && '含按内容识别的 .m 文件'}</Space>
        </>}
        <Space wrap>
          <Tag color={data.templates[key] === data.builtins[key] ? 'default' : 'blue'}>
            {data.templates[key] === data.builtins[key] ? '内置默认' : '自定义'}</Tag>
          <Tag>修订 {version?.revision}</Tag>
          <Typography.Text type="secondary">{version?.updatedAt ? version.updatedAt.replace('T', ' ') : '尚无保存记录'}</Typography.Text>
          {dirty && <Tag color="orange">未保存</Tag>}
        </Space>
        <Alert type="info" title={menu === 'file' ? '影响所有匹配此规则的新审查，路径映射保持不变。'
          : '全局生效，已派发的审查不受影响。平台证据要求和输出协议保持固定。'} />
        <Input.TextArea aria-label={title} value={body} disabled={saving} onChange={e => change(e.target.value)}
          autoSize={{ minRows: 12, maxRows: 25 }} />
        <Space wrap>
          <Button type="primary" loading={saving} disabled={!dirty || !body.trim() || conflict} onClick={save}>保存修改</Button>
          <Button disabled={saving || !dirty} onClick={() => change(data.templates[key])}>撤销编辑</Button>
          <Button disabled={saving || body === data.builtins[key]} onClick={() => change(data.builtins[key])}>恢复默认到草稿</Button>
          <TemplateHistory key={key} name={key} current={body} defaultText={data.builtins[key]} disabled={saving} restore={change} />
          <Typography.Text type="secondary">{new TextEncoder().encode(body).length} 字节 · Markdown 纯文本</Typography.Text>
        </Space>
        {dirty && <details><summary>与已保存内容对比</summary><Diff before={data.templates[key]} after={body} /></details>}
      </> : !error && <Spin />}
    </div>
    {showPreview && <Preview profile={profile} projects={data.projects} patterns={data.patterns} close={() => setShowPreview(false)}
      dirty={profileDirty || dirty} draftKey={key} draftText={menu === 'profile' ? profile?.reviewInstructions : body} />}
  </div>;
}
