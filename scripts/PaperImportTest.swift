// swiftc mac/PaperImport.swift scripts/PaperImportTest.swift -o .work/test-paper-import
// Exercises the importer with generated documents only. No file picker or app state.
import Foundation
import CoreGraphics
import CoreText

@main
enum PaperImportTest {
    static func makePDF(_ url: URL, pages: [String], encrypted: Bool = false) {
        var box = CGRect(x: 0, y: 0, width: 480, height: 240)
        let options: [CFString: Any] = encrypted ? [
            kCGPDFContextOwnerPassword: "test-owner",
            kCGPDFContextUserPassword: "test-reader"
        ] : [:]
        let pdf = CGContext(url as CFURL, mediaBox: &box, options as CFDictionary)!
        let font = CTFontCreateWithName("Helvetica" as CFString, 15, nil)
        for text in pages {
            pdf.beginPDFPage(nil)
            // A vector-only page has no selectable text, like a scan.
            pdf.fill(CGRect(x: 36, y: 40, width: 140, height: 48))
            if !text.isEmpty {
                let line = NSAttributedString(string: text, attributes: [
                    NSAttributedString.Key(kCTFontAttributeName as String): font
                ])
                pdf.textPosition = CGPoint(x: 36, y: 160)
                CTLineDraw(CTLineCreateWithAttributedString(line), pdf)
            }
            pdf.endPDFPage()
        }
        pdf.closePDF()
    }

    static func main() throws {
        let fm = FileManager.default
        let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: dir) }
        func expectError(_ url: URL, _ part: String) throws {
            do {
                _ = try PaperImport.read(url)
                fatalError("expected controlled import error")
            } catch let failure as PaperImport.Failure {
                let message = failure.localizedDescription
                precondition(message.contains(part) && !message.contains(dir.lastPathComponent), message)
            }
        }

        let pdf = dir.appendingPathComponent("双页样本.PDF")
        makePDF(pdf, pages: ["First page", "Second page"])
        let doc = try PaperImport.read(pdf)
        precondition(doc.title == "双页样本" && doc.text == "First page\n\nSecond page")
        precondition(doc.pages == 2 && !doc.truncated)
        precondition(Set(doc.reply.keys) == ["title", "text", "pages", "truncated"])
        let packet = try JSONSerialization.data(withJSONObject: doc.reply)
        precondition(!String(decoding: packet, as: UTF8.self).contains(dir.lastPathComponent))

        let blank = dir.appendingPathComponent("blank.pdf")
        makePDF(blank, pages: [""])
        try expectError(blank, "OCR")
        let locked = dir.appendingPathComponent("locked.pdf")
        makePDF(locked, pages: ["Do not extract"], encrypted: true)
        try expectError(locked, "加密")
        let bad = dir.appendingPathComponent("broken.pdf")
        try Data("empty".utf8).write(to: bad)
        try expectError(bad, "PDF")

        let md = dir.appendingPathComponent("笔记.md")
        try Data("\u{feff}# 样本\n\n文本内容".utf8).write(to: md)
        let markdown = try PaperImport.read(md)
        precondition(markdown.text == "# 样本\n\n文本内容" && markdown.pages == 0)
        let txt = dir.appendingPathComponent("example.txt")
        try "样本".data(using: .utf16)!.write(to: txt)
        let utf16 = try PaperImport.read(txt)
        precondition(utf16.text == "样本")
        let exact = String(repeating: "字", count: 12_000)
        try Data(exact.utf8).write(to: txt)
        let full = try PaperImport.read(txt)
        precondition(!full.truncated && full.text == exact)
        try Data((exact + "更多").utf8).write(to: txt)
        let extended = try PaperImport.read(txt,maxScalars:120_000)
        precondition(!extended.truncated && extended.text.hasSuffix("更多"))
        let clipped = try PaperImport.read(txt)
        precondition(clipped.truncated && clipped.text == exact)
        let prefix = String(exact.dropLast())
        try Data((prefix + "e\u{301}").utf8).write(to: txt)
        let combined = try PaperImport.read(txt)
        precondition(combined.truncated && combined.text == prefix)
        try Data("missing\u{fffd}".utf8).write(to: txt)
        try expectError(txt, "缺字")
        try Data([0xfe, 0xfd]).write(to: txt)
        try expectError(txt, "UTF-8")
        try Data(" \n ".utf8).write(to: txt)
        try expectError(txt, "文字")
        let link = dir.appendingPathComponent("link.md")
        try fm.createSymbolicLink(at: link, withDestinationURL: md)
        try expectError(link, "普通文件")
        try expectError(dir.appendingPathComponent("unsupported.docx"), "本地")
        try expectError(URL(string: "https://example.invalid/sample.pdf")!, "本地")
        print("PaperImport tests passed")
    }
}
