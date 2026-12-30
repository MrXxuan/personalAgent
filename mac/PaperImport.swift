import Cocoa
import PDFKit
import UniformTypeIdentifiers

enum PaperImport {
    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }

    struct Document {
        let title: String
        let text: String
        let pages: Int
        let truncated: Bool
        var reply: [String: Any] {
            ["title": title, "text": text, "pages": pages, "truncated": truncated]
        }
    }

    private static let queue = DispatchQueue(label: "PaperImport", qos: .userInitiated)
    private static let extensions = ["pdf", "txt", "md"]

    @MainActor
    static func open(window: NSWindow, reply: @escaping (Any?, String?) -> Void) {
        guard window.attachedSheet == nil else {
            reply(nil, "请先关闭当前对话框。")
            return
        }
        let panel = NSOpenPanel()
        panel.title = "选择本地论文"
        panel.message = "支持文字版 PDF、TXT 和 Markdown 文档，长文将从前 12 万字中节选，最多预览 12000 字。"
        panel.allowedContentTypes = extensions.compactMap { UTType(filenameExtension: $0) }
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.resolvesAliases = false
        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else {
                reply(false, nil)
                return
            }
            queue.async {
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                do {
                    let doc = try read(url, maxScalars:120_000)
                    DispatchQueue.main.async { reply(doc.reply, nil) }
                } catch {
                    // Never forward a system error that could include a local path.
                    let message = (error as? Failure)?.errorDescription ?? "无法读取所选文档。"
                    DispatchQueue.main.async { reply(nil, message) }
                }
            }
        }
    }

    // Only the native file picker supplies this URL. PDFKit reads the selected
    // bytes directly, without loading a web view, links or external resources.
    static func read(_ url: URL, maxScalars:Int = 12_000) throws -> Document {
        let ext = url.pathExtension.lowercased()
        guard url.isFileURL, url.host?.isEmpty != false, extensions.contains(ext) else {
            throw Failure("请选择本地 PDF、TXT 或 MD 文件。")
        }
        guard let info = try? url.resourceValues(forKeys: [
            .isRegularFileKey, .isSymbolicLinkKey, .volumeIsLocalKey, .ubiquitousItemDownloadingStatusKey, .fileSizeKey
        ]), info.isRegularFile == true, info.isSymbolicLink != true, info.volumeIsLocal == true,
            info.ubiquitousItemDownloadingStatus != .notDownloaded else {
            throw Failure("请先将文件下载到 Mac，再选择本机上的普通文件。")
        }
        let megabytes = ext == "pdf" ? 128 : 16
        let maxBytes = megabytes * 1024 * 1024
        guard let size = info.fileSize, size <= maxBytes else {
            throw Failure("文件太大，请截取需要的部分后再导入，文件大小上限为 \(megabytes) MB。")
        }
        guard let data = try? Data(contentsOf: url, options: .mappedIfSafe), data.count <= maxBytes else {
            throw Failure("无法读取所选文档，请检查文件和读取权限。")
        }
        let title = url.deletingPathExtension().lastPathComponent
            .components(separatedBy: .newlines).joined(separator: " ")
        var body = TextBuffer(maxScalars)
        var pages = 0
        if ext == "pdf" {
            guard data.prefix(1024).range(of: Data("%PDF-".utf8)) != nil,
                  let pdf = PDFDocument(data: data) else {
                throw Failure("无法识别此 PDF，请检查文件是否完整。")
            }
            guard !pdf.isLocked, !pdf.isEncrypted, pdf.allowsCopying else {
                throw Failure("此 PDF 已加密或限制文字复制，请选择允许提取文字的版本。")
            }
            pages = pdf.pageCount
            for index in 0..<pages {
                try autoreleasepool {
                    guard let page = pdf.page(at: index) else {
                        throw Failure("无法读取第 \(index + 1) 页，请检查 PDF 文件是否完整。")
                    }
                    let text = page.string ?? ""
                    if text.isEmpty && page.numberOfCharacters > 0 {
                        throw Failure("PDF 第 \(index + 1) 页存在缺字，请检查字体编码或先做 OCR 文字识别。")
                    }
                    try body.append(text)
                }
                if body.truncated { break }
            }
            guard !body.text.isEmpty else {
                throw Failure("PDF 没有可提取的文字，可能是扫描件。请先进行 OCR 文字识别。")
            }
        } else {
            let utf16 = data.starts(with: [0xff, 0xfe]) || data.starts(with: [0xfe, 0xff])
            guard let content = String(data: data, encoding: utf16 ? .utf16 : .utf8) else {
                throw Failure("无法解码文本，请先将文件另存为 UTF-8。")
            }
            try body.append(content.hasPrefix("\u{feff}") ? String(content.dropFirst()) : content)
            guard !body.text.isEmpty else { throw Failure("文档没有可读取的文字。") }
        }
        return Document(title: title, text: body.text, pages: pages, truncated: body.truncated)
    }

    // The backend counts Unicode scalars. Avoid splitting a composed character
    // (including emoji) at that boundary and keep paragraph breaks between pages.
    private struct TextBuffer {
        var text = ""
        var truncated = false
        private var remaining: Int
        init(_ limit: Int) { remaining = min(120_000, max(1,limit)) }

        mutating func append(_ raw: String) throws {
            let part = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !part.isEmpty else { return }
            let prefix = text.isEmpty ? "" : "\n\n"
            for character in prefix + part {
                let scalars = character.unicodeScalars
                guard scalars.count <= remaining else { truncated = true; return }
                if scalars.contains(where: { $0.value == 0 || $0.value == 0xfffd }) {
                    throw Failure("提取的内容存在缺字或乱码，请检查字体、文本编码或先做 OCR 文字识别。")
                }
                text.append(character)
                remaining -= scalars.count
            }
        }
    }
}
