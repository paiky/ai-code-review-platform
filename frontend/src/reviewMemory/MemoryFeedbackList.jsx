import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Pagination, Select, Table, Tag, Typography } from 'antd';
import { listGlobalMemoryFeedbacks, listMemoryFeedbacks } from './api.js';
import { FEEDBACK_STATUS_OPTIONS, FEEDBACK_TYPES, HANDLING_LABELS, markingLabel } from './feedbackModel.js';

const handlingOptions = Object.entries(HANDLING_LABELS).map(([value, label]) => ({ value, label }));

export default function MemoryFeedbackList({ projectId, refresh, onOpen, globalView = false,
  projectOptions = [], projectLoading, onProjectSearch, projectLabel = (id) => `项目 #${id}` }) {
  const [draft, setDraft] = useState({ projectId: projectId || '', keyword: '', handlingState: globalView ? 'PENDING' : '' });
  const [filters, setFilters] = useState({ ...draft, pageNo: 1, pageSize: 20 });
  const [page, setPage] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(globalView);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const loadPage = useCallback((signal) => globalView ? listGlobalMemoryFeedbacks(filters, signal)
    : listMemoryFeedbacks(projectId, { status: filters.status, pageNo: filters.pageNo, pageSize: filters.pageSize }, signal),
  [projectId, globalView, filters]);
  useEffect(() => {
    const controller = new AbortController();
    setPage({ items: [], total: 0 }); setLoading(true); setError(null);
    loadPage(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data.items.length && filters.pageNo > 1) {
          setFilters(current => ({ ...current, pageNo: Math.max(1, Math.ceil(data.total / current.pageSize)) }));
        } else setPage(data);
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [loadPage, refresh, retry, filters.pageNo]);
  useEffect(() => {
    if (loading || !page.items.some(row => row.handlingState === 'WRITING')) return undefined;
    const timer = window.setTimeout(() => setRetry(value => value + 1), 4000);
    return () => window.clearTimeout(timer);
  }, [page, loading]);
  const filter = (patch) => setFilters((current) => ({ ...current, ...patch, pageNo: 1 }));
  const reload = () => setRetry((value) => value + 1);
  const statusFilter = <Select aria-label="反馈状态筛选" allowClear placeholder="全部反馈状态" options={FEEDBACK_STATUS_OPTIONS}
    value={filters.status || undefined} onChange={(status) => filter({ status: status || '' })} />;
  const emptyText = error ? '加载失败，请重试' : filters.status || filters.handlingState || filters.keyword || (globalView && filters.projectId)
    ? '没有符合筛选条件的反馈' : '暂无反馈';
  const pagination = { current: filters.pageNo, pageSize: filters.pageSize, total: page.total,
    pageSizeOptions: [20, 50, 100],
    onChange: (pageNo, pageSize) => setFilters((current) => ({ ...current, pageNo, pageSize })) };
  const loadError = error && <Alert type="error" title={`反馈加载失败：${error}`} action={<Button onClick={reload}>重试</Button>} />;

  return (
    <div className="memory-feedback-list">
      {globalView ? <>
        <Typography.Paragraph type="secondary">
          先核对原提交和反馈依据。仅记录的误报仍可用于同分支复核，人工确认沉淀后才可在本项目跨分支检索。
        </Typography.Paragraph>
        <form className="memory-marking-query" onSubmit={event => {
          event.preventDefault();
          filter({ ...draft, keyword: draft.keyword.trim() });
        }}>
          <label>关键词<Input aria-label="反馈关键词" placeholder="搜索原结论或误判原因" maxLength={128}
            value={draft.keyword} onChange={event => setDraft({ ...draft, keyword: event.target.value })} /></label>
          <label>项目<Select aria-label="反馈项目筛选" allowClear placeholder="全部项目" value={draft.projectId || undefined}
            showSearch={{ filterOption: false, onSearch: onProjectSearch }} loading={projectLoading}
            options={draft.projectId && !projectOptions.some(item => item.value === draft.projectId)
              ? [{ value: draft.projectId, label: projectLabel(draft.projectId) }, ...projectOptions] : projectOptions}
            onChange={value => setDraft({ ...draft, projectId: value || '' })} /></label>
          <label>处理状态<Select aria-label="处理状态筛选" allowClear placeholder="全部状态" options={handlingOptions}
            value={draft.handlingState || undefined} onChange={value => setDraft({ ...draft, handlingState: value || '' })} /></label>
          <Button type="primary" htmlType="submit">搜索</Button>
        </form>
      </> : <div className="memory-toolbar memory-top-space">
        {statusFilter}
        <Button onClick={reload} loading={loading}>刷新反馈</Button>
      </div>}
      {loadError}
      <Table className="memory-feedback-table memory-project-table memory-library-table" rowKey="id" size="middle" loading={loading}
        dataSource={page.items} pagination={false} tableLayout="fixed" locale={{ emptyText }} columns={[
          { title: '审查问题与依据', render: (_, row) => <>
            <Typography.Text strong>{row.riskTitle || '未命名问题'}</Typography.Text>
            <div className="memory-feedback-reason" title={row.reasonText}>{row.reasonText || '未填写反馈说明'}</div>
          </> },
          { title: '项目 / 任务', width: '20%', render: (_, row) => <>
            {globalView && <div>{projectLabel(String(row.projectId))}</div>}
            <a href={`/tasks/${row.taskId}`} target="_blank" rel="noreferrer">任务 #{row.taskId}</a>
          </> },
          { title: '反馈类型', width: 96, render: (_, row) => FEEDBACK_TYPES[row.feedbackType] || row.feedbackType },
          { title: '打标来源', width: 112, render: (_, row) => markingLabel(row) },
          { title: '处理状态', width: 108, render: (_, row) =>
            <Tag color={{ PENDING: 'gold', PUBLISHED: 'green', WRITING: 'processing' }[row.handlingState]}>
              {HANDLING_LABELS[row.handlingState]}
            </Tag> },
          { title: '操作', width: 116, render: (_, row) =>
            <Button type="link" size="small" onClick={() => onOpen(row.id, row.projectId)}>
              {row.handlingState === 'PENDING' ? '查看并处理' : row.handlingState === 'RECORD_ONLY' ? '查看记录' : '查看详情'}
            </Button> }
        ]} />
      {page.total > 0 && <div className="memory-feedback-footer">
        <Typography.Text type="secondary">共 {page.total} 条反馈</Typography.Text>
        {page.total > 20 && <Pagination {...pagination} size="small" showSizeChanger />}
      </div>}
    </div>
  );
}
