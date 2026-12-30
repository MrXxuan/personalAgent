import Cocoa
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

struct StudioError: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

// The web view never supplies a path. Keep the original untouched until all
// frames have been encoded and the file chosen in NSSavePanel is still current.
private struct StudioDestination {
    let target: URL
    let staging: URL
    private let original: [FileAttributeKey:Any]?

    init(_ url: URL, ext: String) throws {
        guard url.isFileURL, url.pathExtension.lowercased() == ext else {
            throw StudioError("请保留 .\(ext) 文件扩展名。")
        }
        target = url
        staging = url.deletingLastPathComponent().appendingPathComponent(".xiaoju-\(UUID().uuidString).\(ext)")
        original = try? FileManager.default.attributesOfItem(atPath:url.path)
        if let attrs = original, (attrs[.type] as? FileAttributeType) != .typeRegular {
            throw StudioError("请选择普通文件，不能替换文件夹或链接。")
        }
    }

    func publish() throws {
        let files = FileManager.default
        if let prior = original {
            let current = try files.attributesOfItem(atPath:target.path)
            guard (current[.type] as? FileAttributeType) == .typeRegular,
                  prior[.systemFileNumber] as? NSNumber == current[.systemFileNumber] as? NSNumber,
                  prior[.modificationDate] as? Date == current[.modificationDate] as? Date,
                  prior[.size] as? NSNumber == current[.size] as? NSNumber else {
                throw StudioError("目标文件在导出期间发生了变化，请换一个文件名重试。")
            }
            _ = try files.replaceItemAt(target,withItemAt:staging)
        } else {
            try files.moveItem(at:staging,to:target)
        }
    }

    func discard() { try? FileManager.default.removeItem(at:staging) }
}

// Only one decoded frame is needed at a time. A successful frame reply
// provides backpressure to the JS renderer, independent of playback speed.
final class StudioMovie {
    private let output: StudioDestination
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let audio: NarrationTrack?
    private let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private let frames: Int
    private var next = 0
    private let width = 960, height = 540

    init(url: URL, seconds: Int, narration: StudioNarration? = nil, film: Bool = false) throws {
        let maximum = film || narration != nil ? StudioNarration.maxSeconds : 30
        guard (1...maximum).contains(seconds) else { throw StudioError("时长应为 1 到 \(maximum) 秒。") }
        if let narration, seconds != narration.durations.reduce(0,+) {
            throw StudioError("讲解时长与声音不一致，请重新配音。")
        }
        frames = seconds * 24
        let destination = try StudioDestination(url,ext:"mp4")
        var started = false
        defer { if !started { destination.discard() } }
        output = destination
        writer = try AVAssetWriter(outputURL:output.staging,fileType:.mp4)
        input = AVAssetWriterInput(mediaType:.video,outputSettings:[
            AVVideoCodecKey:AVVideoCodecType.h264, AVVideoWidthKey:width, AVVideoHeightKey:height,
            AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:5_000_000,AVVideoExpectedSourceFrameRateKey:24]
        ])
        input.expectsMediaDataInRealTime = false
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:[
            kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String:width, kCVPixelBufferHeightKey as String:height,
            kCVPixelBufferCGImageCompatibilityKey as String:true,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String:true
        ])
        guard writer.canAdd(input) else { throw StudioError("这台 Mac 暂时无法导出 H.264 视频。") }
        writer.add(input)
        if let narration {
            audio = try NarrationTrack(narration,writer:writer)
        } else { audio = nil }
        guard writer.startWriting() else { throw StudioError("无法创建 MP4，请检查保存位置和可用空间。") }
        writer.startSession(atSourceTime:.zero)
        started = true
    }

    func append(index: String, jpeg: String) throws {
        guard index == String(next), next < frames else { throw StudioError("视频帧顺序错误，请重新导出。") }
        guard jpeg.utf8.count <= 4 * 1024 * 1024, let bytes = Data(base64Encoded:jpeg),
              bytes.starts(with:[0xff,0xd8,0xff]),
              let source = CGImageSourceCreateWithData(bytes as CFData,nil),
              let props = CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
              props[kCGImagePropertyPixelWidth] as? Int == width, props[kCGImagePropertyPixelHeight] as? Int == height,
              let image = CGImageSourceCreateImageAtIndex(source,0,nil) else {
            throw StudioError("视频帧必须是 960 × 540 的 JPEG 图片。")
        }
        let deadline = ProcessInfo.processInfo.systemUptime + 5
        try audio?.drain()
        while !input.isReadyForMoreMediaData {
            try audio?.drain()
            guard writer.status == .writing, ProcessInfo.processInfo.systemUptime < deadline else {
                throw StudioError("编码器未能接收画面，请重试。")
            }
            Thread.sleep(forTimeInterval:0.003)
        }
        var pixel: CVPixelBuffer?
        guard let pool = adaptor.pixelBufferPool, CVPixelBufferPoolCreatePixelBuffer(nil,pool,&pixel)==kCVReturnSuccess,
              let pixel, CVPixelBufferLockBaseAddress(pixel,[]) == kCVReturnSuccess else {
            throw StudioError("无法分配视频缓冲区，请稍后重试。")
        }
        do {
            defer { CVPixelBufferUnlockBaseAddress(pixel,[]) }
            guard let context = CGContext(data:CVPixelBufferGetBaseAddress(pixel),width:width,height:height,
                                          bitsPerComponent:8,bytesPerRow:CVPixelBufferGetBytesPerRow(pixel),
                                          space:CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo:CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue)
                else { throw StudioError("无法绘制视频帧。") }
            context.draw(image,in:CGRect(x:0,y:0,width:width,height:height))
        }
        guard adaptor.append(pixel,withPresentationTime:CMTime(value:Int64(next),timescale:24)) else {
            throw StudioError("写入视频帧失败，请检查磁盘空间。")
        }
        next += 1
    }

    func finish(_ done: @escaping () -> Void) throws {
        guard next == frames, writer.status == .writing else { throw StudioError("画面不完整，请重新导出视频。") }
        input.markAsFinished()
        try audio?.finish()
        writer.endSession(atSourceTime:CMTime(value:Int64(frames),timescale:24))
        writer.finishWriting(completionHandler:done)
    }

    func publish() throws {
        guard writer.status == .completed else { throw StudioError("MP4 编码失败，请检查可用空间后重试。") }
        try output.publish()
    }

    func cancel() {
        if writer.status == .writing { writer.cancelWriting() }
        output.discard()
    }
    deinit { output.discard() }
}

final class StudioExport {
    typealias Reply = (Any?,String?) -> Void
    private var movie: StudioMovie?
    private var narrator: StudioNarrator?
    private var narration: StudioNarration?
    private var panel: NSSavePanel?
    private var pending = false
    private let queue = DispatchQueue(label:"local.zhiyu.studio.export",qos:.userInitiated)
    private let formats = ["game":("小橘游戏","html"),"video":("小橘动画","html"),
                           "code":("创作代码","js"),"script":("讲解稿","txt"),"mp4":("小橘动画","mp4"),"webm":("小橘动画","webm")]

    private func failure(_ error: Error,_ reply: Reply) {
        reply(nil,(error as? StudioError)?.errorDescription ?? "导出失败，请检查目标文件夹权限与磁盘空间。")
    }

    func shutdown() {
        narrator?.cancel()
        narrator = nil
        narration = nil
        panel?.cancel(nil)
        let active = movie
        movie = nil
        if pending || active != nil { queue.sync { active?.cancel() } }
        pending = false
    }

    func handle(_ body: [String:String], window: NSWindow, reply: @escaping Reply) {
        let op = body["op"] ?? "", id = body["id"] ?? ""
        if op == "studioMovieCancel" {
            shutdown()
            reply(true,nil)
            return
        }
        guard panel == nil, !pending, narrator == nil else { reply(nil,"请等待上一次配音或保存操作完成。");return }
        if op == "studioMovieFrame" || op == "studioMovieFinish" {
            guard let active = movie else { reply(nil,"请先选择视频保存位置。");return }
            pending = true
            let finish = op == "studioMovieFinish"
            let done: (Error?) -> Void = { error in
                DispatchQueue.main.async {
                    guard active === self.movie else { reply(false,nil);return }
                    self.pending = false
                    do {
                        if let error { throw error }
                        if finish {
                            try active.publish()
                            self.movie = nil
                        }
                        reply(true,nil)
                    } catch {
                        self.shutdown()
                        self.failure(error,reply)
                    }
                }
            }
            queue.async {
                do {
                    if finish {try active.finish { done(nil) }}
                    else {try active.append(index:id,jpeg:body["data"] ?? "");done(nil)}
                } catch { done(error) }
            }
            return
        }
        guard movie == nil else { reply(nil,"已有视频正在导出。");return }
        let encoded = body["data"] ?? ""
        if op == "studioNarrate" {
            let worker = StudioNarrator()
            narrator = worker
            narration = nil
            DispatchQueue.global(qos:.userInitiated).async {
                let result = Result { try worker.synthesize(voice:id,json:encoded) }
                DispatchQueue.main.async {
                    guard self.narrator === worker else { reply(false,nil);return }
                    self.narrator = nil
                    switch result {
                    case .success(let voice):
                        self.narration = voice
                        reply(["durations":voice.durations,"voice":voice.voice],nil)
                    case .failure(let error):
                        self.failure(error,reply)
                    }
                }
            }
            return
        }
        let begin = op == "studioMovieBegin"
        let seconds = Int(id) ?? 0
        let narrated = begin && encoded == "narrated"
        let film = narrated || (begin && encoded == "film")
        let validMovie = (film || encoded.isEmpty) && (1...(film ? StudioNarration.maxSeconds : 30)).contains(seconds)
        guard !narrated || narration?.durations.reduce(0,+) == seconds else {
            narration = nil
            reply(nil,"请重新生成配音，再按实际分镜时长导出。");return
        }
        if !narrated { narration = nil }
        guard begin ? validMovie : op == "studioSave",
              let (name,ext) = formats[begin ? "mp4" : id], let type = UTType(filenameExtension:ext) else {
            reply(nil,"不支持的格式或时长。");return
        }
        let text = ext == "html" || ext == "js" || ext == "txt"
        guard begin || !encoded.isEmpty && encoded.utf8.count <= (text ? 4 : 96)*1024*1024 else {
            reply(nil,"导出内容为空或文件过大，请缩短内容后重试。");return
        }
        let picker = NSSavePanel()
        picker.nameFieldStringValue = (film ? "小橘讲解" : name)+"."+ext
        picker.allowedContentTypes = [type]
        picker.allowsOtherFileTypes = false
        picker.isExtensionHidden = false
        picker.canCreateDirectories = true
        picker.prompt = "导出"
        panel = picker
        picker.beginSheetModal(for:window) { response in
            self.panel = nil
            defer { self.narration = nil }
            guard response == .OK, let url = picker.url else { reply(false,nil);return }
            do {
                if begin {
                    if narrated && self.narration == nil { reply(false,nil);return }
                    self.movie = try StudioMovie(url:url,seconds:seconds,narration:self.narration,film:film)
                    reply(true,nil)
                    return
                }
                let destination = try StudioDestination(url,ext:ext)
                self.pending = true
                self.queue.async {
                    do {
                        defer { destination.discard() }
                        guard let data = Data(base64Encoded:encoded), !data.isEmpty,
                              text ? String(data:data,encoding:.utf8) != nil :
                                (ext == "mp4" ? data.dropFirst(4).starts(with:"ftyp".utf8) : data.starts(with:[0x1a,0x45,0xdf,0xa3]))
                        else { throw StudioError("导出内容与文件格式不匹配。") }
                        try data.write(to:destination.staging,options:.withoutOverwriting)
                        try destination.publish()
                        DispatchQueue.main.async { self.pending = false;reply(true,nil) }
                    } catch {
                        DispatchQueue.main.async { self.pending = false;self.failure(error,reply) }
                    }
                }
            } catch { self.failure(error,reply) }
        }
    }
}
