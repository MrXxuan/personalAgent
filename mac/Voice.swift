import Foundation
import AVFoundation
import Speech

// Serialize the microphone lifecycle and audio delivery. Cancelling or replacing
// a command drains its capture before another session starts. No files are made.
private final class CommandMicrophone: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    private static let queue = DispatchQueue(label: "local.zhiyu.command.audio", qos: .userInitiated)
    private var session: AVCaptureSession?
    private var request: SFSpeechAudioBufferRecognitionRequest?

    func begin(_ request: SFSpeechAudioBufferRecognitionRequest, ready: @escaping (Bool) -> Void) {
        Self.queue.async { [self] in
            let stream = AVCaptureSession()
            let output = AVCaptureAudioDataOutput()
            guard let mic = AVCaptureDevice.default(for: .audio),
                  let input = try? AVCaptureDeviceInput(device: mic),
                  stream.canAddInput(input) else { ready(false); return }
            stream.addInput(input)
            guard stream.canAddOutput(output) else { ready(false); return }
            output.setSampleBufferDelegate(self, queue: Self.queue)
            stream.addOutput(output)
            self.session = stream
            self.request = request
            stream.startRunning()
            ready(stream.isRunning)
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                       from connection: AVCaptureConnection) {
        request?.appendAudioSampleBuffer(sampleBuffer)
    }

    func end() {
        Self.queue.async { [self] in
            request?.endAudio()
            request = nil
            session?.stopRunning()
            session = nil
        }
    }
}

final class AssistantVoice: NSObject, AVSpeechSynthesizerDelegate {
    var onEvent: (([String:String]) -> Void)?
    private lazy var qwen = LocalSpeech { [weak self] type, text in
        self?.send(type,text,mode:"qwen")
    }
    private var reader: AVSpeechSynthesizer?
    private var sequence = 0
    private var recognizing = false
    private var capture: CommandMicrophone?
    private var recognizer: SFSpeechRecognizer?
    private var task: SFSpeechRecognitionTask?
    private var transcript = ""
    private var silence: DispatchWorkItem?
    private var limit: DispatchWorkItem?
    private let language = "zh-CN"

    // Inspect permissions without prompting, recording or enabling network speech.
    static func inputStatus() -> String {
        let mic = AVCaptureDevice.authorizationStatus(for: .audio)
        let speech = SFSpeechRecognizer.authorizationStatus()
        func state(_ allowed: Bool, _ fresh: Bool) -> String {
            allowed ? "已允许" : fresh ? "待授权" : "未允许"
        }
        let local = SFSpeechRecognizer(locale: Locale(identifier:"zh-CN"))?.supportsOnDeviceRecognition == true
        return "麦克风" + state(mic == .authorized, mic == .notDetermined)
            + " · 语音识别" + state(speech == .authorized, speech == .notDetermined)
            + " · 离线普通话" + (local ? "可用" : "暂不可用")
    }

    private func send(_ type: String, _ text: String = "", mode: String = "") {
        onEvent?(["type": type, "text": text, "mode": mode])
    }

    func handle(_ body: [String:String], reply: @escaping (Any?,String?) -> Void) {
        precondition(Thread.isMainThread)
        switch body["op"] {
        case "inputStatus":
            reply(Self.inputStatus(),nil)
            return
        case "qwenStatus":
            reply(qwen.status, nil)
            return
        case "qwenUnload":
            let busy = qwen.active
            qwen.shutdown()
            if busy {send("idle")}
        case "voices":
            let list = AVSpeechSynthesisVoice.speechVoices()
                .filter { $0.language.hasPrefix("zh") }
                .map { ["id": $0.identifier, "name": $0.name, "lang": $0.language] }
            reply(list, nil)
            return
        case "speak":
            let text = (body["id"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { reply(nil, "没有可朗读的内容。"); return }
            guard text.count <= 12000 else { reply(nil, "内容较长，请分段朗读。"); return }
            if let id = body["voice"], id.hasPrefix("qwen:") {
                guard qwen.available else {reply(nil,"未找到本地语音模型，请选择系统声音。");return}
                resetListener()
                stopReader()
                qwen.speak(text, speaker:String(id.dropFirst(5)), rate:Float(body["rate"] ?? "") ?? 1)
                reply(true,nil)
                return
            }
            let choice = body["voice"].flatMap { $0.isEmpty ? nil : AVSpeechSynthesisVoice(identifier: $0) }
            guard let voice = choice ?? AVSpeechSynthesisVoice(language: language) else {
                reply(nil, "未找到中文声音，请在系统设置中下载普通话声音。")
                return
            }
            resetListener()
            stopReader()
            let speech = AVSpeechUtterance(string: text)
            speech.voice = voice
            let factor = Float(body["rate"] ?? "") ?? 1
            speech.rate = AVSpeechUtteranceDefaultSpeechRate * (factor.isFinite ? min(1.6, max(0.6, factor)) : 1)
            let synth = AVSpeechSynthesizer()
            reader = synth
            synth.delegate = self
            synth.speak(speech)
            send("speaking")
        case "pauseSpeech":
            if qwen.active { qwen.pause() }
            if let synth = reader, synth.pauseSpeaking(at: .immediate) { send("paused") }
        case "resumeSpeech":
            if qwen.active { qwen.resume() }
            if let synth = reader, synth.continueSpeaking() { send("speaking") }
        case "stopSpeech":
            if reader != nil || qwen.active { stopReader(); send("idle") }
        case "listen":
            stopReader()
            resetListener()
            recognizing = true
            reply(true, nil)
            authorize(sequence, allowNetwork: body["allowNetwork"] == "1")
            return
        case "stopListen":
            guard recognizing else {
                reply(nil,"当前没有正在进行的听写，请点麦克风重新开始。");return
            }
            finishCapture()
        case "cancelListen":
            if recognizing { resetListener(); send("idle") }
        default:
            reply(nil, "不支持的语音操作。")
            return
        }
        reply(true, nil)
    }

    func shutdown() {
        qwen.shutdown()
        resetListener()
        stopReader()
    }

    private func stopReader() {
        qwen.stop()
        reader?.delegate = nil
        reader?.stopSpeaking(at: .immediate)
        reader = nil
    }

    private func readerCompleted(_ synth: AVSpeechSynthesizer) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.reader === synth else { return }
            self.reader = nil
            self.send("idle")
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        readerCompleted(synthesizer)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        readerCompleted(synthesizer)
    }

    // Every callback, including the OS permission dialogs, belongs to exactly
    // one request. A stale permission reply must never re-open the microphone.
    private func authorize(_ id: Int, allowNetwork: Bool) {
        let deadline = DispatchWorkItem { [weak self] in
            guard let self, self.sequence == id, self.task == nil else {return}
            self.fail("等待语音授权超时，请检查系统的语音识别和麦克风权限，再点麦克风。")
        }
        limit=deadline
        DispatchQueue.main.asyncAfter(deadline:.now()+60,execute:deadline)
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            DispatchQueue.main.async {
                guard let self, self.sequence == id else { return }
                guard status == .authorized else {
                    self.fail("语音识别未获授权。请在「系统设置 → 隐私与安全性 → 语音识别」中允许个人助理。")
                    return
                }
                guard let service = SFSpeechRecognizer(locale: Locale(identifier: self.language)) else {
                    self.fail("系统未提供普通话语音识别，可以改用键盘。")
                    return
                }
                let local = service.supportsOnDeviceRecognition
                guard local || allowNetwork else {
                    self.fail("本机普通话识别不可用。可先在系统键盘设置中启用普通话听写，或选择允许 Apple 联网识别。")
                    return
                }
                guard service.isAvailable else {
                    self.fail("普通话语音识别暂不可用，请改用键盘或稍后重试。")
                    return
                }
                self.recognizer = service
                AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
                    DispatchQueue.main.async {
                        guard let self, self.sequence == id else { return }
                        guard granted else {
                            self.fail("麦克风未获授权。请在「系统设置 → 隐私与安全性 → 麦克风」中允许个人助理。")
                            return
                        }
                        self.startListening(id, local: local)
                    }
                }
            }
        }
    }

    private func startListening(_ id: Int, local: Bool) {
        limit?.cancel()
        guard let service = recognizer, service.isAvailable,
              !local || service.supportsOnDeviceRecognition else {
            fail("语音识别服务不可用，请稍后重试。")
            return
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = local
        request.taskHint = .dictation
        request.shouldReportPartialResults = true
        request.contextualStrings = ["今日简报", "待办", "求职行情", "论文追踪", "游戏榜单", "动漫更新",
                                     "小橘", "我的关注", "论文讲解", "创作工坊", "次日日报"]
        let mic = CommandMicrophone()
        capture = mic
        task = service.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.sequence == id else { return }
                if let result {
                    let proposed = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !proposed.isEmpty, proposed != self.transcript {
                        self.transcript = proposed
                        if !result.isFinal {
                            self.send("partial", proposed)
                            self.resetSilence(id)
                        }
                    }
                    if result.isFinal { self.complete(); return }
                }
                if error != nil {
                    if self.transcript.isEmpty { self.fail("没有识别到语音，请检查麦克风或改用键盘。") }
                    else { self.complete() }
                }
            }
        }
        mic.begin(request) { [weak self] ready in
            DispatchQueue.main.async {
                guard let self, self.sequence == id, self.capture != nil else { return }
                guard ready else { self.fail("未找到可用麦克风，请检查系统输入设备。"); return }
                self.send("listening", mode: local ? "local" : "network")
            }
        }
        let deadline = DispatchWorkItem { [weak self] in
            guard let self, self.sequence == id else { return }
            self.finishCapture()
        }
        limit = deadline
        DispatchQueue.main.asyncAfter(deadline: .now() + 15, execute: deadline)
    }

    private func resetSilence(_ id: Int) {
        guard capture != nil else { return }
        silence?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.sequence == id else { return }
            self.finishCapture()
        }
        silence = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8, execute: item)
    }

    private func finishCapture() {
        if task == nil { fail("还未开始录音，请先完成语音识别与麦克风授权。");return }
        guard let mic = capture else { return }
        capture = nil
        mic.end()
        send("finishing")
        limit?.cancel()
        silence?.cancel()
        let id = sequence
        let fallback = DispatchWorkItem { [weak self] in
            guard let self, self.sequence == id else { return }
            self.complete()
        }
        limit = fallback
        DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: fallback)
    }

    private func resetListener() {
        sequence &+= 1
        recognizing = false
        silence?.cancel()
        silence = nil
        limit?.cancel()
        limit = nil
        capture?.end()
        capture = nil
        task?.cancel()
        task = nil
        recognizer = nil
        transcript = ""
    }

    private func complete() {
        let text = transcript
        resetListener()
        if text.isEmpty { send("error", "没有听清，请再说一次。") }
        else { send("final", text) }
    }

    private func fail(_ reason: String) {
        resetListener()
        send("error", reason)
    }
}
