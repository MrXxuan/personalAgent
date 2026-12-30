import Foundation
import AVFoundation

/// A single, lazily started MLX process. No HTTP listener, model files in the
/// bundle, recorded speech on disk, or credentials in the process environment.
final class LocalSpeech {
    static let idleSeconds = 60
    private let root: URL
    private let script: URL?
    private var interpreter: URL { root.appendingPathComponent("venv/bin/python") }
    private var model: URL { root.appendingPathComponent("model", isDirectory: true) }
    private var worker: Process?
    private var input: FileHandle?
    private var timeout: DispatchWorkItem?
    private var generation = 0
    private var requestID = 0
    private var produced = false
    private var finished = false
    private var pending = 0
    private var paused = false
    private var speed: Float = 1
    private var engine: AVAudioEngine?
    private var node: AVAudioPlayerNode?
    private let notify: (String,String) -> Void
    private(set) var active = false
    var loaded: Bool { worker?.isRunning == true }
    var available: Bool {
        let fm = FileManager.default
        guard let script, fm.isReadableFile(atPath: script.path),
              fm.isExecutableFile(atPath: interpreter.path) else { return false }
        for (name, size) in [("model.safetensors",1625226859),("speech_tokenizer/model.safetensors",682293092)] {
            let url = model.appendingPathComponent(name)
            if (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) != size { return false }
        }
        return fm.isReadableFile(atPath: model.appendingPathComponent("config.json").path)
    }
    var status: [String:Any] {
        ["available":available, "loaded":loaded, "idleSeconds":Self.idleSeconds]
    }
    init(script: URL? = Bundle.main.url(forResource: "qwen_worker", withExtension: "py"),
         notify: @escaping (String,String) -> Void) {
        self.root = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/个人助理/Qwen3-TTS-1.7B",isDirectory:true)
        self.script = script
        self.notify = notify
    }

    private func start() throws {
        guard !loaded else { return }
        guard let script, available else { throw CocoaError(.fileNoSuchFile) }
        let process = Process(), commands = Pipe(), sound = Pipe()
        process.executableURL = interpreter
        process.arguments = ["-I","-B","-u",script.path,model.path]
        process.currentDirectoryURL = root
        process.environment = [
            "PATH":"/usr/bin:/bin:/usr/sbin:/sbin", "LANG":"en_US.UTF-8",
            "HOME":NSHomeDirectory(), "TMPDIR":NSTemporaryDirectory(),
            "HF_HUB_OFFLINE":"1", "HF_HUB_DISABLE_TELEMETRY":"1",
            "TRANSFORMERS_OFFLINE":"1", "TOKENIZERS_PARALLELISM":"false",
            "DO_NOT_TRACK":"1", "OMP_NUM_THREADS":"1", "OPENBLAS_NUM_THREADS":"1"
        ]
        process.standardInput = commands
        process.standardOutput = sound
        process.standardError = FileHandle.nullDevice
        try process.run()
        worker = process
        input = commands.fileHandleForWriting
        _ = fcntl(commands.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        generation += 1
        let token = generation
        let read = sound.fileHandleForReading
        DispatchQueue.global(qos:.userInitiated).async { [weak self] in
            var buffer = Data()
            while true {
                let bytes = read.availableData
                if bytes.isEmpty {break}
                buffer.append(bytes)
                while let end = buffer.firstIndex(of: 10) {
                    let line = Data(buffer[..<end])
                    buffer.removeSubrange(...end)
                    guard let fields = try? JSONSerialization.jsonObject(with:line) as? [String:Any] else { continue }
                    DispatchQueue.main.async { [weak self] in
                        guard let self, self.generation == token else {return}
                        self.receive(fields)
                    }
                }
                if buffer.count > 12*1024*1024 {break}
            }
            DispatchQueue.main.async { [weak self] in
                guard let self, self.generation == token else {return}
                if self.active && !self.finished {self.fail("本地语音进程已退出，请重试或切换系统声音。")}
                else {self.dropWorker()}
            }
        }
    }

    func speak(_ text:String, speaker:String, rate:Float) {
        if active {stop()}
        cancelTimer()
        requestID += 1
        let id = requestID
        produced = false
        finished = false
        paused = false
        active = true
        speed = rate.isFinite ? min(1.6,max(0.6,rate)) : 1
        let warm = loaded
        do {
            try start()
            guard let writer = input else {throw CocoaError(.fileWriteUnknown)}
            var packet = try JSONSerialization.data(withJSONObject:["id":id,"voice":speaker.lowercased(),"text":text])
            packet.append(10)
            let bytes = packet
            notify("preparing",warm ? "正在合成语音…" : "正在加载本地语音…")
            armTimer(seconds:120)
            DispatchQueue.global(qos:.userInitiated).async { [weak self] in
                do { try writer.write(contentsOf:bytes) }
                catch {
                    DispatchQueue.main.async { [weak self] in
                        guard let self, self.active, self.requestID == id else {return}
                        self.fail("无法连接本地语音进程，请再试一次。")
                    }
                }
            }
        } catch {
            fail("本地语音运行环境不可用，请检查安装或选择系统声音。")
        }
    }

    private func receive(_ data:[String:Any]) {
        guard active, data["id"] as? Int == requestID, !finished else {return}
        switch data["event"] as? String {
        case "audio":
            guard let encoded = data["pcm"] as? String, let bytes = Data(base64Encoded:encoded),
                  let hz = data["hz"] as? Int, hz == 24000,
                  !bytes.isEmpty, bytes.count % 4 == 0, bytes.count <= 8*1024*1024 else {
                fail("本地语音数据不完整，请重试。"); return
            }
            do { try enqueue(bytes) }
            catch { fail("音频设备暂不可用，请检查声音输出。");return }
            if !paused {armTimer(seconds:120)}
        case "done":
            finished = true
            guard produced else {fail("这段内容没有可朗读的文字。");return}
            if pending == 0 {complete()}
            else if !paused {armTimer(seconds:Self.idleSeconds)}
        case "error":
            fail("小橘暂时无法合成这段内容，请重试或切换系统声音。")
        default: break
        }
    }

    private func enqueue(_ bytes:Data) throws {
        guard let format = AVAudioFormat(standardFormatWithSampleRate:24000,channels:1),
              let buffer = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(bytes.count / 4)),
              let samples = buffer.floatChannelData?[0] else {throw CocoaError(.coderInvalidValue)}
        buffer.frameLength = buffer.frameCapacity
        bytes.withUnsafeBytes { src in
            UnsafeMutableRawPointer(samples).copyMemory(from:src.baseAddress!,byteCount:bytes.count)
        }
        if engine == nil {
            let output = AVAudioEngine()
            let player = AVAudioPlayerNode()
            output.attach(player)
            if abs(speed-1) > 0.01 {
                let tempo = AVAudioUnitTimePitch()
                tempo.rate = speed
                output.attach(tempo)
                output.connect(player,to:tempo,format:format)
                output.connect(tempo,to:output.mainMixerNode,format:format)
            } else {output.connect(player,to:output.mainMixerNode,format:format)}
            #if SILENT_SPEECH_TEST
            output.mainMixerNode.outputVolume = 0
            #endif
            output.prepare()
            try output.start()
            engine = output
            node = player
        }
        let id = requestID
        pending += 1
        produced = true
        node?.scheduleBuffer(buffer,completionCallbackType:.dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                guard let self, self.active, self.requestID == id else {return}
                self.pending -= 1
                if self.finished && self.pending == 0 {self.complete()}
            }
        }
        if !paused && node?.isPlaying != true {node?.play();notify("speaking","")}
    }
    func pause() {
        guard active, produced, !paused else {return}
        paused = true
        node?.pause()
        notify("paused","")
        armTimer(seconds:Self.idleSeconds)
    }
    func resume() {
        guard active, paused else {return}
        paused = false
        node?.play()
        notify("speaking","")
        armTimer(seconds:finished ? Self.idleSeconds : 120)
    }
    private func clearPlayer() {
        active = false
        requestID += 1
        node?.stop()
        engine?.stop()
        engine = nil
        node = nil
        pending = 0
        paused = false
    }
    private func complete() {
        clearPlayer()
        if loaded {armTimer(seconds:Self.idleSeconds)}
        notify("idle","")
    }
    private func fail(_ message:String) {
        shutdown()
        notify("error",message)
    }
    func stop() {
        guard active else {return}
        clearPlayer()
        // Terminate in-flight GPU inference rather than letting a cancelled
        // long article monopolize the next request.
        if !finished {dropWorker()}
        else if loaded {armTimer(seconds:Self.idleSeconds)}
    }
    func shutdown() {clearPlayer();dropWorker()}
    private func dropWorker() {
        cancelTimer()
        generation += 1
        let child = worker
        worker = nil
        if child?.isRunning == true {child?.terminate()}
        input = nil
    }
    private func cancelTimer() {timeout?.cancel(); timeout = nil}
    private func armTimer(seconds:Int) {
        cancelTimer()
        let task = DispatchWorkItem { [weak self] in
            guard let self else { return }
            if self.active && !self.finished {
                if self.paused {self.shutdown();self.notify("idle","")}
                else {self.fail("本地语音生成超时，已释放内存。")}
            } else {self.dropWorker()}
        }
        timeout = task
        DispatchQueue.main.asyncAfter(deadline:.now()+Double(seconds),execute:task)
    }
}
