import { publicDemo } from '../portable';

export function PortableAIHelp() {
  if (publicDemo) return null;
  return (
    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
      完整工作台的部署说明：
      <a className="underline" href="/源码运行说明.txt" target="_blank" rel="noreferrer">本地运行说明</a>
      {' · '}
      <a className="underline" href="/AI配置说明.txt" target="_blank" rel="noreferrer">云端配置说明</a>
    </p>
  );
}
