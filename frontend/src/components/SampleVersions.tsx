export function SampleVersions() {
  return (
    <details className="text-xs leading-relaxed">
      <summary className="cursor-pointer underline" style={{ color: 'var(--accent-primary)' }}>版本区别与部署方式</summary>
      <div className="space-y-2 mt-2" style={{ color: 'var(--text-secondary)' }}>
        <p><strong>单篇样刊体验版</strong>固定收录《图书馆该数什么？》。可查本文词义、查看预置译文、听英美音录音，并对照参考摘要自评。没有每日更新、实时 AI 精解或摘要评分。</p>
        <p><strong>完整工作台（自行部署）</strong>首次运行也从样刊开始。你可以导入自己的期刊、安装扩展词库，并使用设备语音或配置的朗读服务。配置服务端模型后，可实时解析选区、批改中英文摘要；配置出刊任务后可生成新刊。个人站历史期刊不随源码分发。</p>
        <p>Windows 用户可从 GitHub 版本附件下载完整版 KaoyanRead-Setup-x64.exe，安装后从桌面启动。其他部署方式见 README。在线试读和 Windows 样刊包共用相同的单篇内容。</p>
      </div>
    </details>
  );
}
