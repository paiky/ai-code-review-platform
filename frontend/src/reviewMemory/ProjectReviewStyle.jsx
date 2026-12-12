import { useEffect, useState } from 'react';
import { Alert, Button, Empty, Spin, Typography } from 'antd';
import { fetchApi } from '../api.js';

export default function ProjectReviewStyle({ projectId, onOpen }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    setError(''); setItems(null);
    fetchApi(`/api/projects/${projectId}/review-memory/style`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setItems(data); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [projectId, retry]);
  if (!projectId) return <Empty description="先选择项目" />;
  if (error) return <Alert type="error" title={error} action={<Button onClick={() => setRetry(retry + 1)}>重试</Button>} />;
  if (!items) return <Spin />;
  if (!items.length) return <Empty description="当前项目暂无生效的误判规则" />;
  return items.map(item => <section key={item.sourceId}>
    <Typography.Title level={5}>{item.title}</Typography.Title>
    {item.bindingPaths.length > 0 && <p>项目路径：{item.bindingPaths.join('、')}</p>}
    {item.entryPaths.length > 0 && <p>案例路径：{item.entryPaths.join('、')}</p>}
    <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.content}</div>
    <Button type="link" onClick={() => onOpen(item.feedbackId)}>来源案例 #{item.feedbackId}</Button>
    <a href={`/tasks/${item.taskId}`}>原审查任务 #{item.taskId}</a>
  </section>);
}
