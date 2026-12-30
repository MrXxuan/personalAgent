import AVFoundation
import Foundation

// Each scene ends on a whole second of the same 24 kHz clock used by the movie.
struct StudioNarration {
    static let rate = 24_000
    static let maxSeconds = 1_200
    static let maxScenes = 60
    let durations: [Int]
    let voice: String
    fileprivate let pcm: Data

    // Only callers explicitly requesting the whole waveform need to hold an
    // array of all samples. The MP4 writer reads directly from mapped PCM.
    var samples: [Float] { pcm.withUnsafeBytes { Array($0.bindMemory(to:Float.self)) } }
    var sampleCount: Int { pcm.count / MemoryLayout<Float>.size }

    fileprivate init(pcm: Data, durations: [Int], voice: String) {
        self.pcm = pcm
        self.durations = durations
        self.voice = voice
    }

    init(clips: [[Float]], voice: String) throws {
        guard (1...Self.maxScenes).contains(clips.count) else { throw StudioError("讲解需要 1 至 60 个分镜。") }
        let spool = try NarrationSpool()
        for clip in clips {
            try spool.append(clip.withUnsafeBytes { Data($0) })
            try spool.endScene()
        }
        self = try spool.finish(voice:voice)
    }
}

// Keep no growing array of all chapters alongside the speech model. The file
// is private, closed before mapping and unlinked as soon as mapping succeeds.
private final class NarrationSpool {
    private let location: URL
    private let output: FileHandle
    private var durations: [Int] = []
    private var total = 0, current = 0
    private var audible = false
    private let tooLong = StudioError("讲解超过 20 分钟，请缩短讲稿或分批导出。")

    init() throws {
        let files = FileManager.default
        let path = files.temporaryDirectory.appendingPathComponent(UUID().uuidString+".pcm")
        guard files.createFile(atPath:path.path, contents:nil, attributes:[.posixPermissions:0o600]),
              let file = try? FileHandle(forWritingTo:path) else {
            try? files.removeItem(at:path)
            throw StudioError("无法创建临时音轨，请检查可用空间。")
        }
        location = path
        output = file
    }

    deinit {
        try? output.close()
        try? FileManager.default.removeItem(at:location)
    }

    func append(_ data: Data) throws {
        guard !data.isEmpty, data.count % 4 == 0 else { throw StudioError("配音数据不完整。") }
        let count = data.count / 4
        guard current + count <= (StudioNarration.maxSeconds-total) * StudioNarration.rate else { throw tooLong }
        try data.withUnsafeBytes { bytes in
            for value in bytes.bindMemory(to:Float.self) {
                guard value.isFinite else { throw StudioError("配音数据异常，请重试。") }
                if abs(value) > 0.0001 { audible = true }
            }
        }
        try output.write(contentsOf:data)
        current += count
    }

    func endScene() throws {
        guard audible else { throw StudioError("没有生成可用的声音，请检查讲稿或切换声音。") }
        let rate = StudioNarration.rate
        let seconds = (current + rate / 10 + rate - 1) / rate
        guard total + seconds <= StudioNarration.maxSeconds else { throw tooLong }
        try output.write(contentsOf:Data(count:(seconds * rate - current) * 4))
        durations.append(seconds)
        total += seconds
        current = 0
        audible = false
    }

    func finish(voice: String) throws -> StudioNarration {
        try output.close()
        let data = try Data(contentsOf:location,options:.alwaysMapped)
        guard (1...StudioNarration.maxScenes).contains(durations.count), current == 0,
              data.count == total * StudioNarration.rate * 4 else { throw StudioError("讲解音轨不完整。") }
        try FileManager.default.removeItem(at:location)
        return StudioNarration(pcm:data,durations:durations,voice:voice)
    }
}

final class StudioNarrator {
    private let script: URL?
    private let root: URL
    private let lock = NSLock()
    private var active: Process?
    private var cancelled = false

    init(script: URL? = Bundle.main.url(forResource:"qwen_worker",withExtension:"py"),
         root: URL = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/个人助理/Qwen3-TTS-1.7B", isDirectory:true)) {
        self.script = script
        self.root = root
    }

    func cancel() {
        lock.lock()
        cancelled = true
        let child = active
        lock.unlock()
        if let child, child.isRunning { child.terminate() }
    }

    private func checkCancellation() throws {
        lock.lock()
        defer { lock.unlock() }
        if cancelled { throw StudioError("已取消配音。") }
    }

    func synthesize(voice: String, json: String) throws -> StudioNarration {
        guard ["qwen:Serena","qwen:Vivian","system"].contains(voice), json.utf8.count <= 64 * 1024,
              let lines = try? JSONDecoder().decode([String].self, from:Data(json.utf8)),
              (1...StudioNarration.maxScenes).contains(lines.count), lines.allSatisfy({
                  (1...80).contains($0.count) && $0.utf8.count <= 640 &&
                  $0.rangeOfCharacter(from:.alphanumerics) != nil && !$0.contains("\0")
              }) else { throw StudioError("每次可配音 1 至 60 段，每段请填写 1 至 80 字。") }

        try checkCancellation()
        let spool = try NarrationSpool()
        let files = FileManager.default
        let python = root.appendingPathComponent("venv/bin/python")
        let model = root.appendingPathComponent("model")
        if voice != "system", let script, files.isReadableFile(atPath:script.path),
           files.isExecutableFile(atPath:python.path),
           ["config.json","model.safetensors","speech_tokenizer/model.safetensors"].allSatisfy({
               files.isReadableFile(atPath:model.appendingPathComponent($0).path)
           }) {
            try qwen(voice:String(voice.dropFirst(5)).lowercased(), lines:lines, script:script,
                     python:python, model:model, spool:spool)
            try checkCancellation()
            return try spool.finish(voice:voice)
        }
        for line in lines {
            try checkCancellation()
            try autoreleasepool {
                try systemSpeech(line,spool:spool)
                try spool.endScene()
            }
        }
        try checkCancellation()
        return try spool.finish(voice:"system")
    }

    // Each request gets a fresh timeout, even when the same model process
    // serves all scenes. Only one short paragraph is ever in the input pipe.
    private func run(_ executable: URL, args: [String], timeout: Double, failure: String,
                     work: (FileHandle,FileHandle,() -> Void) throws -> Void) throws {
        let child = Process(), commands = Pipe(), sound = Pipe()
        child.executableURL = executable
        child.arguments = args
        child.environment = [
            "PATH":"/usr/bin:/bin:/usr/sbin:/sbin", "LANG":"en_US.UTF-8",
            "HOME":NSHomeDirectory(), "TMPDIR":NSTemporaryDirectory(),
            "HF_HUB_OFFLINE":"1", "HF_HUB_DISABLE_TELEMETRY":"1",
            "TRANSFORMERS_OFFLINE":"1", "TOKENIZERS_PARALLELISM":"false",
            "DO_NOT_TRACK":"1", "OMP_NUM_THREADS":"1", "OPENBLAS_NUM_THREADS":"1"
        ]
        child.standardInput = commands
        child.standardOutput = sound
        child.standardError = FileHandle.nullDevice
        lock.lock()
        guard !cancelled else { lock.unlock(); throw StudioError("已取消配音。") }
        do { try child.run() } catch { lock.unlock(); throw StudioError(failure) }
        active = child
        lock.unlock()
        let watchdog = DispatchSource.makeTimerSource(queue:DispatchQueue.global())
        watchdog.setEventHandler { if child.isRunning { child.terminate() } }
        let reset = { watchdog.schedule(deadline:.now()+timeout) }
        reset()
        watchdog.resume()
        let writer = commands.fileHandleForWriting
        defer {
            watchdog.cancel()
            try? writer.close()
            if child.isRunning { child.terminate() }
            lock.lock()
            active = nil
            lock.unlock()
        }
        _ = fcntl(writer.fileDescriptor, F_SETNOSIGPIPE, 1)
        do {
            try work(writer,sound.fileHandleForReading,reset)
            child.waitUntilExit()
            try checkCancellation()
            guard child.terminationStatus == 0 else { throw StudioError(failure) }
        } catch {
            try checkCancellation()
            if !child.isRunning && child.terminationReason == .uncaughtSignal {
                throw StudioError("本段配音超时或进程中断，请缩短讲稿或更换声音。")
            }
            throw (error as? StudioError) ?? StudioError(failure)
        }
    }

    private func systemSpeech(_ text: String, spool: NarrationSpool) throws {
        let errorText = "系统中文配音不可用，请在 macOS 设置中安装普通话声音后重试。"
        let files = FileManager.default
        let folder = files.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory:true)
        try files.createDirectory(at:folder, withIntermediateDirectories:false, attributes:[.posixPermissions:0o700])
        defer { try? files.removeItem(at:folder) }
        let output = folder.appendingPathComponent("voice.caf")
        let plain = text.replacingOccurrences(of:"[[",with:" ").replacingOccurrences(of:"]]",with:" ")
        try run(URL(fileURLWithPath:"/usr/bin/say"), args:[
            "-v","Tingting","-f","-","--data-format=LEF32@24000","--channels=1","-o",output.path
        ], timeout:30, failure:errorText) { input,_,_ in
            try input.write(contentsOf:Data((plain+"\n").utf8))
            try input.close()
        }
        guard let file = try? AVAudioFile(forReading:output), file.processingFormat.channelCount == 1,
              file.processingFormat.sampleRate == Double(StudioNarration.rate),
              file.length > 0, file.length <= StudioNarration.maxSeconds * StudioNarration.rate,
              let pcm = AVAudioPCMBuffer(pcmFormat:file.processingFormat, frameCapacity:AVAudioFrameCount(StudioNarration.rate))
        else { throw StudioError(errorText) }
        while file.framePosition < file.length {
            try checkCancellation()
            try file.read(into:pcm)
            guard pcm.frameLength > 0, let samples = pcm.floatChannelData?[0] else { throw StudioError(errorText) }
            try spool.append(Data(bytes:samples,count:Int(pcm.frameLength) * 4))
        }
    }

    private func qwen(voice: String, lines: [String], script: URL, python: URL, model: URL, spool: NarrationSpool) throws {
        let failure = "本地配音未完成，请缩短讲稿或选择系统声音。"
        try run(python,args:["-I","-B","-u",script.path,model.path],timeout:180,failure:failure) { input,sound,reset in
            var buffer = Data()
            for (index,line) in lines.enumerated() {
                try checkCancellation()
                reset()
                var packet = try JSONSerialization.data(withJSONObject:["id":index,"text":line,"voice":voice,"narration":true])
                packet.append(10)
                try input.write(contentsOf:packet)
                var finished = false
                while !finished {
                    try checkCancellation()
                    try autoreleasepool {
                        while !buffer.contains(10) {
                            let chunk = sound.availableData
                            guard !chunk.isEmpty, buffer.count + chunk.count <= 12*1024*1024 else { throw StudioError(failure) }
                            buffer.append(chunk)
                        }
                        guard let end = buffer.firstIndex(of:10),
                              let row = try JSONSerialization.jsonObject(with:Data(buffer[..<end])) as? [String:Any],
                              row["id"] as? Int == index else { throw StudioError(failure) }
                        buffer.removeSubrange(...end)
                        switch row["event"] as? String {
                        case "audio":
                            guard row["hz"] as? Int == StudioNarration.rate, let pcm = row["pcm"] as? String,
                                  let data = Data(base64Encoded:pcm) else { throw StudioError(failure) }
                            try spool.append(data)
                        case "done":
                            try spool.endScene()
                            finished = true
                        default: throw StudioError(failure)
                        }
                    }
                }
            }
            try input.close()
        }
    }
}

// Give the AAC encoder its own rate of supply. It can need more than one
// second of input before the H.264 encoder accepts another frame.
final class NarrationTrack {
    private let input: AVAssetWriterInput
    private let pcm: Data
    private let sampleCount: Int
    private let format: AVAudioFormat
    private let samplesPerFrame = StudioNarration.rate / 24
    private var offset = 0

    init(_ speech: StudioNarration, writer: AVAssetWriter) throws {
        pcm = speech.pcm
        sampleCount = speech.sampleCount
        let rate = Double(StudioNarration.rate)
        input = AVAssetWriterInput(mediaType:.audio, outputSettings:[
            AVFormatIDKey:kAudioFormatMPEG4AAC, AVSampleRateKey:rate,
            AVNumberOfChannelsKey:1, AVEncoderBitRateKey:64_000
        ])
        guard let pcm = AVAudioFormat(commonFormat:.pcmFormatFloat32, sampleRate:rate, channels:1, interleaved:true),
              writer.canAdd(input) else { throw StudioError("无法在视频中添加 AAC 声音。") }
        format = pcm
        writer.add(input)
    }

    func drain() throws {
        while offset < sampleCount && input.isReadyForMoreMediaData {
            try append()
            offset += samplesPerFrame
            if offset == sampleCount { input.markAsFinished() }
        }
    }

    func finish() throws {
        let deadline = ProcessInfo.processInfo.systemUptime + 8
        while offset < sampleCount {
            guard ProcessInfo.processInfo.systemUptime < deadline else {
                throw StudioError("未能完成讲解音轨编码，请重试。")
            }
            try drain()
            if offset < sampleCount { Thread.sleep(forTimeInterval:0.003) }
        }
    }

    private func append() throws {
        let failure = StudioError("无法写入讲解音轨，请重新导出。")
        var bytes = MemoryLayout<Float>.size
        let size = samplesPerFrame * bytes
        var block: CMBlockBuffer?
        guard offset + samplesPerFrame <= sampleCount,
              CMBlockBufferCreateWithMemoryBlock(allocator:nil,memoryBlock:nil,blockLength:size,blockAllocator:nil,
                customBlockSource:nil,offsetToData:0,dataLength:size,flags:0,blockBufferOut:&block) == noErr,
              let block else { throw failure }
        let code = pcm.withUnsafeBytes { pcm in
            CMBlockBufferReplaceDataBytes(with:pcm.baseAddress!.advanced(by:offset * bytes),blockBuffer:block,
                                          offsetIntoDestination:0,dataLength:size)
        }
        let rate = CMTimeScale(StudioNarration.rate)
        var timing = CMSampleTimingInfo(duration:CMTime(value:1,timescale:rate),
            presentationTimeStamp:CMTime(value:Int64(offset),timescale:rate),decodeTimeStamp:.invalid)
        var buffer: CMSampleBuffer?
        guard code == noErr, CMSampleBufferCreateReady(allocator:nil,dataBuffer:block,formatDescription:format.formatDescription,
            sampleCount:samplesPerFrame,sampleTimingEntryCount:1,sampleTimingArray:&timing,sampleSizeEntryCount:1,
            sampleSizeArray:&bytes,sampleBufferOut:&buffer) == noErr, let buffer else { throw failure }
        guard input.append(buffer) else { throw failure }
    }
}
