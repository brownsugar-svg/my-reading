# 电子书阅读

在左侧「电子书库」导入 EPUB、PDF、TXT、DOCX、FB2、HTML 或 Markdown。可关联已有书单，或创建在读记录。

- EPUB 保留原书排版、图片与目录，支持划线与笔记。
- PDF 可按原版阅读并划线，也可切换文字版；支持导出 TXT、重新排版的 EPUB。
- 扫描 PDF 支持本地简体中文、英文 OCR，可选择转换页码范围、取消后续页处理。
- 自动保存续读位置，可调整字号／页面大小及纸白、浅绿、夜读背景。
- 阅读会话和实际阅读日保存在本地，接入阅读热力图。
- 摘录笔记可放入书评编辑框，确认保存后生效；可标记读完。
- 笔记导出为 Markdown；完整书库、原文件、进度、笔记可备份为 ZIP，再导入恢复。

## 数据保存与限制

电子书、笔记、进度、会话放在当前浏览器的 IndexedDB。书单仍使用原有本地存储。电子书不会上传到 GitHub 或其他服务器；不同设备和浏览器不自动同步，清理网站数据会清空本地书库。迁移请使用完整 ZIP 备份。

页面原有「导出备份」只导出书单；电子书使用书库内的「备份电子书与笔记」。

MOBI、AZW3、KFX 暂不能直接阅读，请先用 Calibre 将无 DRM 文件转换为 EPUB。有密码或 DRM 的书不能直接导入。单本文件上限 150 MB。TXT 支持 UTF-8、UTF-16、GB18030。DOCX、FB2、HTML、Markdown 以文字排版导入。

PDF 转 EPUB 是文字重排，不保证保留原版分栏、公式、表格和插图。扫描识别效果取决于清晰度与字体，重要内容请核对；大文件建议分段转换。

请通过在线网站或本地 HTTP 服务打开阅读器；双击 file:// 页面可能无法启动 PDF worker。

## 固定版本的本地组件

运行组件均位于 `vendor/reader`，许可证随文件保留：

- PDF.js 6.5.438（Apache-2.0），包含中文 CMaps、标准字体和 WASM。
- EPUB.js 0.3.93（BSD-2-Clause）、JSZip 3.10.1（采用 MIT 许可）。
- Mammoth 1.11.0（BSD-2-Clause）。
- Tesseract.js / Core 7.0.0（Apache-2.0）。
- @tesseract.js-data/eng、chi_sim 1.0.0，识别用的语言数据。

## 验证

使用隔离的本机 Chrome 和自建测试文件检查：五种格式的导入、EPUB/PDF 原版划线、TXT 高亮持久化、笔记导出、刷新续读、PDF 转 TXT、TXT 转 EPUB、扫描 PDF OCR 与 EPUB 导出、完整备份恢复、手机布局。测试不使用私人电子书或日常浏览器数据。

测试工具与生成文件分别在 `tests/tools` 和 `tests/output`，不提交 GitHub。准备测试依赖后运行 `npm test`。
