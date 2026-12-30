import AVFoundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

@main
struct NarrationTest {
    static func jpeg() -> String {
        let ctx = CGContext(data:nil,width:960,height:540,bitsPerComponent:8,bytesPerRow:0,
                            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(red:0.7,green:0.4,blue:0.3,alpha:1)
        ctx.fill(CGRect(x:0,y:0,width:960,height:540))
        let data = NSMutableData()
        let writer = CGImageDestinationCreateWithData(data,UTType.jpeg.identifier as CFString,1,nil)!
        CGImageDestinationAddImage(writer,ctx.makeImage()!,nil)
        precondition(CGImageDestinationFinalize(writer))
        return (data as Data).base64EncodedString()
    }

    static func main() async throws {
        if CommandLine.arguments.dropFirst().first == "-I" {
            try mockWorker()
            return
        }
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:false)
        defer { try? FileManager.default.removeItem(at:root) }
        let f = root.appendingPathComponent("studio.mp4")
        let unavailable = StudioNarrator(script:nil,root:root)
        let tooMany = String(decoding:try JSONEncoder().encode(Array(repeating:"段",count:61)),as:UTF8.self)
        for invalid in ["[]", #"["一",""]"#, tooMany, "[\""+String(repeating:"长",count:81)+"\"]"] {
            precondition((try? unavailable.synthesize(voice:"system",json:invalid)) == nil)
        }
        let tone: [Float] = (0..<12_000).map { 0.3 * sin(Float($0) * 0.1) }
        let test = try StudioNarration(clips:[tone,tone+tone+tone],voice:"test")
        let single = try StudioNarration(clips:[tone],voice:"test")
        precondition(single.durations == [1] && single.samples[0..<tone.count].elementsEqual(tone))
        precondition(test.durations == [1,2] && test.sampleCount == 72_000)
        precondition((try? StudioNarration(clips:[tone,[0]],voice:"test")) == nil)
        precondition((try? StudioMovie(url:f,seconds:2,narration:test)) == nil)
        precondition((try? StudioMovie(url:f,seconds:31)) == nil)
        precondition((try? StudioMovie(url:f,seconds:1201,film:true)) == nil)
        let long = try longSpeech(root:root)
        precondition(long.durations == Array(repeating:3,count:60))
        precondition(long.sampleCount == 180 * StudioNarration.rate)
        print("PASS 60 scenes, 180 seconds of simulated speech")
        // Exercise the full length allowance without rendering thousands of frames.
        let silent = try StudioMovie(url:f,seconds:1200,film:true)
        silent.cancel()
        let extended = try StudioMovie(url:f,seconds:180,narration:long)
        try extended.append(index:"0",jpeg:jpeg())
        extended.cancel()
        let movie = try StudioMovie(url:f,seconds:3,narration:test)
        movie.cancel()
        let contents = try FileManager.default.contentsOfDirectory(atPath:root.path)
        precondition(contents.isEmpty)
        try await verify(test, file:f)

        // CI does not require any installed voices, downloaded models or an audio device.
        if let choice = ProcessInfo.processInfo.environment["TEST_STUDIO_NARRATION"] {
            let json = #"["今天介绍一篇论文。","我们来看主要结果。"]"#
            let worker = choice == "fallback" ? unavailable :
                StudioNarrator(script:URL(fileURLWithPath:"mac/qwen_worker.py"))
            let speech = try worker.synthesize(voice:choice == "fallback" ? "qwen:Serena" : choice,json:json)
            precondition(speech.voice == (choice == "fallback" ? "system" : choice))
            try await verify(speech,file:root.appendingPathComponent("spoken.mp4"))
        }
    }

    // A pipe-only stand-in for the model. Reading the next command after
    // emitting audio also detects blocking when a long input fills stdin.
    static func mockWorker() throws {
        let samples = [Float](repeating:0.1,count:StudioNarration.rate*2)
        let pcm = samples.withUnsafeBytes { Data($0).base64EncodedString() }
        while let line = readLine() {
            let fields = try JSONSerialization.jsonObject(with:Data(line.utf8)) as! [String:Any]
            let id = fields["id"] as! Int
            let response = "{\"id\":\(id),\"event\":\"audio\",\"hz\":24000,\"pcm\":\"\(pcm)\"}\n" +
                "{\"id\":\(id),\"event\":\"done\"}\n"
            try FileHandle.standardOutput.write(contentsOf:Data(response.utf8))
        }
    }

    static func longSpeech(root: URL) throws -> StudioNarration {
        let model = root.appendingPathComponent("simulated")
        let fm = FileManager.default
        try fm.createDirectory(at:model.appendingPathComponent("model/speech_tokenizer"),withIntermediateDirectories:true)
        defer { try? fm.removeItem(at:model) }
        try fm.createDirectory(at:model.appendingPathComponent("venv/bin"),withIntermediateDirectories:true)
        for path in ["config.json","model.safetensors","speech_tokenizer/model.safetensors"] {
            try Data().write(to:model.appendingPathComponent("model/"+path))
        }
        let binary = URL(fileURLWithPath:CommandLine.arguments[0]).standardizedFileURL
        try fm.createSymbolicLink(at:model.appendingPathComponent("venv/bin/python"),withDestinationURL:binary)
        let lines = Array(repeating:String(repeating:"讲",count:80),count:60)
        let json = String(decoding:try JSONEncoder().encode(lines),as:UTF8.self)
        let stopped = StudioNarrator(script:binary,root:model)
        stopped.cancel()
        precondition((try? stopped.synthesize(voice:"qwen:Serena",json:json)) == nil)
        return try StudioNarrator(script:binary,root:model).synthesize(voice:"qwen:Serena",json:json)
    }

    static func verify(_ track: StudioNarration, file: URL) async throws {
        let seconds = track.durations.reduce(0,+)
        let movie = try StudioMovie(url:file,seconds:seconds,narration:track)
        let frame = jpeg()
        for n in 0..<(seconds*24) {
            try autoreleasepool { try movie.append(index:String(n),jpeg:frame) }
        }
        try await withCheckedThrowingContinuation { (done:CheckedContinuation<Void,Error>) in
            do { try movie.finish { done.resume() } }
            catch { done.resume(throwing:error) }
        }
        try movie.publish()
        let asset = AVURLAsset(url:file)
        let duration = try await asset.load(.duration)
        let video = try await asset.loadTracks(withMediaType:.video).first!
        let audio = try await asset.loadTracks(withMediaType:.audio).first!
        let fps = try await video.load(.nominalFrameRate)
        let size = try await video.load(.naturalSize)
        let videoFormat = try await video.load(.formatDescriptions).first!
        let audioFormat = try await audio.load(.formatDescriptions).first!
        precondition(fps == 24 && size == CGSize(width:960,height:540))
        precondition(CMFormatDescriptionGetMediaSubType(videoFormat) == kCMVideoCodecType_H264)
        precondition(CMFormatDescriptionGetMediaSubType(audioFormat) == kAudioFormatMPEG4AAC)
        precondition(abs(duration.seconds - Double(seconds)) < 0.05)

        // Verify actual decoded samples in each scene, without playback.
        let reader = try AVAssetReader(asset:asset)
        let output = AVAssetReaderTrackOutput(track:audio,outputSettings:[
            AVFormatIDKey:kAudioFormatLinearPCM, AVLinearPCMBitDepthKey:32, AVLinearPCMIsFloatKey:true
        ])
        reader.add(output)
        precondition(reader.startReading())
        var pcm = [Float]()
        while let sample = output.copyNextSampleBuffer(), let block = sample.dataBuffer {
            let n = CMBlockBufferGetDataLength(block)
            var chunk = [Float](repeating:0,count:n/4)
            let status = chunk.withUnsafeMutableBytes { bytes in
                CMBlockBufferCopyDataBytes(block,atOffset:0,dataLength:n,destination:bytes.baseAddress!)
            }
            precondition(status == noErr)
            pcm.append(contentsOf:chunk)
        }
        precondition(reader.status == .completed)
        precondition(abs(pcm.count - track.sampleCount) <= 1024)
        var offset = 0
        for duration in track.durations {
            let next = offset + duration * StudioNarration.rate
            precondition(pcm[offset..<min(next,pcm.count)].contains { abs($0) > 0.001 })
            offset = next
        }
        print("PASS",track.voice,track.durations,"960x540 H.264 24 fps, decoded AAC samples",pcm.count)
    }
}
