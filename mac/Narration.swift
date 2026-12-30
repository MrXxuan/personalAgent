import AVFoundation
import Foundation

// All voices produce mono Float32 PCM. Rounding each scene up to a whole
// second keeps JS frame boundaries and the audio clock on the exact same grid.
struct StudioNarration {
    static let rate = 24_000
    let durations: [Int]
    let samples: [Float]
    let voice: String

    init(clips: [[Float]], voice: String) throws {
        guard (2...6).contains(clips.count) else { throw StudioError("讲解需要 2 至 6 个分镜。") }
        var pcm: [Float] = [], timing: [Int] = []
        for clip in clips {
            guard clip.contains(where: { abs($0) > 0.0001 }), clip.allSatisfy(\.isFinite) else {
                throw StudioError("没有生成可用的声音，请检查讲稿或切换声音。")
            }
            let duration = (clip.count + Self.rate / 10 + Self.rate - 1) / Self.rate
            guard pcm.count + duration * Self.rate <= Self.rate * 120 else {
                throw StudioError("讲解超过 120 秒，请缩短讲稿后再导出。")
            }
            timing.append(duration)
            pcm.append(contentsOf: clip)
            pcm.append(contentsOf: repeatElement(Float.zero, count:duration * Self.rate - clip.count))
        }
        self.samples = pcm
        self.durations = timing
        self.voice = voice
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

    func synthesize(voice: String, json: String) throws -> StudioNarration {
        guard ["qwen:Serena","qwen:Vivian","system"].contains(voice), json.utf8.count <= 12_000,
              let lines = try? JSONDecoder().decode([String].self, from:Data(json.utf8)),
              (2...6).contains(lines.count), lines.allSatisfy({
                  (1...180).contains($0.count) && $0.utf8.count <= 800 &&
                  $0.rangeOfCharacter(from:.alphanumerics) != nil && !$0.contains("\0")
              }) else { throw StudioError("每次可配音 2 至 6 段，每段请填写 1 至 180 字。") }

        let files = FileManager.default
        let python = root.appendingPathComponent("venv/bin/python")
        let model = root.appendingPathComponent("model")
        if voice != "system", let script, files.isReadableFile(atPath:script.path),
           files.isExecutableFile(atPath:python.path),
           ["config.json","model.safetensors","speech_tokenizer/model.safetensors"].allSatisfy({
               files.isReadableFile(atPath:model.appendingPathComponent($0).path)
           }) {
            let clips = try qwen(voice:String(voice.dropFirst(5)).lowercased(), lines:lines,
                                 script:script, python:python, model:model)
            return try StudioNarration(clips:clips,voice:voice)
        }
        return try StudioNarration(clips:lines.map { try systemSpeech($0) },voice:"system")
    }

    // Both speech engines take text through stdin, never as arguments. No
    // playback device, network service, command shell or external URL is used.
    private func run(_ executable: URL, args: [String], input: Data, timeout: Double,
                     failure: String, read: (FileHandle) throws -> Void) throws {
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
        let watchdog = DispatchWorkItem {
            if child.isRunning { child.terminate() }
        }
        DispatchQueue.global().asyncAfter(deadline:.now()+timeout, execute:watchdog)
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
            try writer.write(contentsOf:input)
            try writer.close()
            try read(sound.fileHandleForReading)
            child.waitUntilExit()
            guard child.terminationStatus == 0 else { throw StudioError(failure) }
        } catch let error as StudioError { throw error }
          catch { throw StudioError(failure) }
    }

    private func systemSpeech(_ text: String) throws -> [Float] {
        let errorText = "系统中文配音不可用，请在 macOS 设置中安装普通话声音后重试。"
        let files = FileManager.default
        let folder = files.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory:true)
        try files.createDirectory(at:folder, withIntermediateDirectories:false, attributes:[.posixPermissions:0o700])
        defer { try? files.removeItem(at:folder) }
        let output = folder.appendingPathComponent("voice.caf")
        let plain = text.replacingOccurrences(of:"[[",with:" ").replacingOccurrences(of:"]]",with:" ")
        try run(URL(fileURLWithPath:"/usr/bin/say"), args:[
            "-v","Tingting","-f","-","--data-format=LEF32@24000","--channels=1","-o",output.path
        ], input:Data((plain+"\n").utf8), timeout:30, failure:errorText) { _ in }
        guard let file = try? AVAudioFile(forReading:output), file.processingFormat.channelCount == 1,
              file.processingFormat.sampleRate == Double(StudioNarration.rate),
              file.length > 0, file.length <= 120 * StudioNarration.rate,
              let pcm = AVAudioPCMBuffer(pcmFormat:file.processingFormat, frameCapacity:AVAudioFrameCount(file.length)),
              (try? file.read(into:pcm)) != nil, pcm.frameLength > 0, let samples = pcm.floatChannelData?[0]
        else { throw StudioError(errorText) }
        return Array(UnsafeBufferPointer(start:samples, count:Int(pcm.frameLength)))
    }

    private func qwen(voice: String, lines: [String], script: URL, python: URL, model: URL) throws -> [[Float]] {
        let failure = "本地配音未完成，请缩短讲稿或选择系统声音。"
        var input = Data()
        for (i, line) in lines.enumerated() {
            input.append(try JSONSerialization.data(withJSONObject:["id":i,"text":line,"voice":voice]))
            input.append(10)
        }
        var clips = [[Float]](repeating:[], count:lines.count)
        var index = 0, total = 0
        try run(python,args:["-I","-B","-u",script.path,model.path],input:input,timeout:300,failure:failure) { sound in
            var buffer = Data()
            while true {
                let chunk = sound.availableData
                if chunk.isEmpty { break }
                buffer.append(chunk)
                guard buffer.count < 12*1024*1024 else { throw StudioError(failure) }
                while let end = buffer.firstIndex(of:10) {
                    let row = try JSONSerialization.jsonObject(with:Data(buffer[..<end])) as? [String:Any]
                    buffer.removeSubrange(...end)
                    guard index < clips.count, let row, row["id"] as? Int == index else { throw StudioError(failure) }
                    switch row["event"] as? String {
                    case "audio":
                        guard row["hz"] as? Int == StudioNarration.rate, let pcm = row["pcm"] as? String,
                              let data = Data(base64Encoded:pcm), data.count % 4 == 0 else { throw StudioError(failure) }
                        total += data.count / 4
                        guard total <= 120 * StudioNarration.rate else {
                            throw StudioError("讲解超过 120 秒，请缩短讲稿。")
                        }
                        data.withUnsafeBytes { clips[index].append(contentsOf:$0.bindMemory(to:Float.self)) }
                    case "done": index += 1
                    default: throw StudioError(failure)
                    }
                }
            }
        }
        guard index == lines.count else { throw StudioError(failure) }
        return clips
    }
}

// Give the AAC encoder its own rate of supply. It can need more than one
// second of input before the H.264 encoder accepts another frame.
final class NarrationTrack {
    private let input: AVAssetWriterInput
    private let samples: [Float]
    private let format: AVAudioFormat
    private let samplesPerFrame = StudioNarration.rate / 24
    private var offset = 0

    init(_ speech: StudioNarration, writer: AVAssetWriter) throws {
        samples = speech.samples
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
        while offset < samples.count && input.isReadyForMoreMediaData {
            try append()
            offset += samplesPerFrame
            if offset == samples.count { input.markAsFinished() }
        }
    }

    func finish() throws {
        let deadline = ProcessInfo.processInfo.systemUptime + 8
        while offset < samples.count {
            guard ProcessInfo.processInfo.systemUptime < deadline else {
                throw StudioError("未能完成讲解音轨编码，请重试。")
            }
            try drain()
            if offset < samples.count { Thread.sleep(forTimeInterval:0.003) }
        }
    }

    private func append() throws {
        let failure = StudioError("无法写入讲解音轨，请重新导出。")
        var bytes = MemoryLayout<Float>.size
        let size = samplesPerFrame * bytes
        var block: CMBlockBuffer?
        guard offset + samplesPerFrame <= samples.count,
              CMBlockBufferCreateWithMemoryBlock(allocator:nil,memoryBlock:nil,blockLength:size,blockAllocator:nil,
                customBlockSource:nil,offsetToData:0,dataLength:size,flags:0,blockBufferOut:&block) == noErr,
              let block else { throw failure }
        let code = samples.withUnsafeBytes { pcm in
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
