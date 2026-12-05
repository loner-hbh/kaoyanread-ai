import { publicDemo } from '../portable';

export function PortableAIHelp() {
  if (publicDemo) return <p className="text-xs">试读版提供随刊词义和参考摘要。</p>;
  return (
    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
      实时 AI 精解和摘要批改需要配置服务。
      <a className="underline" href="/源码运行说明.txt" target="_blank" rel="noreferrer">本地运行说明</a>
      {' · '}
      <a className="underline" href="/AI配置说明.txt" target="_blank" rel="noreferrer">云端配置说明</a>
    </p>
  );
}
