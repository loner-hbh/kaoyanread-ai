export function PortableAIHelp() {
  return (
    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
      实时 AI 精解和摘要批改需要配置服务。
      <a className="underline" href="/源码运行说明.txt" target="_blank" rel="noreferrer">本地运行说明</a>
      {' · '}
      <a className="underline" href="/AI配置说明.txt" target="_blank" rel="noreferrer">云端配置说明</a>
    </p>
  );
}
