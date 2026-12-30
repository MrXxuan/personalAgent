import Foundation

// Calendar components follow the Mac's current time zone, including DST.
struct DailySchedule {
    static let label = "local.zhiyu.assistant.daily"
    static let disabledKey = "dailyReminderDisabled"
    static let timeKey = "dailyReminderTime"
    static let queue = DispatchQueue(label: label + ".settings", qos: .userInitiated)

    let hour: Int
    let minute: Int
    let enabled: Bool
    var time: String { String(format: "%02d:%02d", hour, minute) }

    init?(_ text: String, enabled: Bool) {
        let bytes = Array(text.utf8)
        guard bytes.count == 5, bytes[2] == 58,
              [0,1,3,4].allSatisfy({ (48...57).contains(bytes[$0]) }),
              let h = Int(text.prefix(2)), h < 24,
              let m = Int(text.suffix(2)), m < 60 else { return nil }
        hour = h
        minute = m
        self.enabled = enabled
    }

    static func saved(_ defaults: UserDefaults = .standard) -> DailySchedule {
        let enabled = !defaults.bool(forKey: disabledKey)
        return DailySchedule(defaults.string(forKey: timeKey) ?? "", enabled: enabled)
            ?? DailySchedule("11:00", enabled: enabled)!
    }

    struct Failure: LocalizedError {
        let message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
    }

    // Capture launchctl's service state without invoking a shell. Drain the pipe
    // before waiting so that a large diagnostic never blocks the process.
    private static func launchctl(_ arguments: [String]) throws -> String? {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        process.arguments = arguments
        process.standardOutput = output
        process.standardError = output
        try process.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    func install(force: Bool = false) throws {
        let app = Bundle.main.bundleURL
        guard app.pathExtension == "app" else {
            throw Failure("请从已安装的个人助理中设置提醒。")
        }
        let directory = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents")
        do {
            try sync(directory: directory, app: app, force: force, run: Self.launchctl)
        } catch let error as Failure { throw error }
        catch { throw Failure("未能更新 Mac 定时提醒。请检查当前用户的启动项权限。") }
        let defaults = UserDefaults.standard
        defaults.set(time, forKey: Self.timeKey)
        defaults.set(!enabled, forKey: Self.disabledKey)
    }

    func sync(directory: URL, app: URL, force: Bool = false,
              run: ([String]) throws -> String?) throws {
        let domain = "gui/\(getuid())"
        let service = domain + "/" + Self.label
        let file = directory.appendingPathComponent(Self.label + ".plist")
        let fm = FileManager.default
        try fm.createDirectory(at: directory, withIntermediateDirectories: true)
        let original = fm.fileExists(atPath:file.path) ? try Data(contentsOf:file) : nil
        if let original {
            guard let old = try PropertyListSerialization.propertyList(from:original, format:nil) as? [String:Any],
                  old["Label"] as? String == Self.label else {
                throw Failure("定时提醒配置与应用不匹配，已保留原文件。")
            }
        }
        // The short-lived opener owns the launchd job, never the visible app.
        // A new instance routes --daily to the running copy, if any.
        let plist: [String:Any] = [
            "Label": Self.label, "ProcessType": "Interactive",
            "ProgramArguments": ["/usr/bin/open", "-g", "-n", app.path, "--args", "--daily"],
            "StartCalendarInterval": ["Hour":hour, "Minute":minute],
            "Disabled": !enabled
        ]
        let updated = try PropertyListSerialization.data(fromPropertyList:plist,format:.xml,options:0)
        let previous = try run(["print",service])
        let loaded = previous != nil
        if !force && original == updated && enabled == loaded { return }
        // A pre-upgrade agent might still own the user's open application.
        let direct = previous?.contains("/Contents/MacOS/PersonalAssistant") == true
        if let previous, previous.split(separator:"\n").contains(where: {
            let line = $0.trimmingCharacters(in:.whitespaces)
            return line == "pid = \(getpid())" || (direct && line.hasPrefix("pid = "))
        }) {
            throw Failure("请先退出由旧定时任务启动的个人助理，再手动打开并保存提醒时间。")
        }
        try updated.write(to:file,options:.atomic)
        var unloaded = false
        do {
            if loaded {
                guard try run(["bootout",service]) != nil else {
                    throw Failure("未能停用原定时提醒，请稍后再试。")
                }
                unloaded = true
            }
            if enabled {
                guard try run(["bootstrap",domain,file.path]) != nil else {
                    throw Failure("Mac 未能启用新提醒，请检查系统设置中的登录项与扩展。")
                }
            }
        } catch {
            do {
                if let original { try original.write(to:file,options:.atomic) }
                else { try fm.removeItem(at:file) }
                if unloaded {
                    guard original != nil, try run(["bootstrap",domain,file.path]) != nil else {
                        throw Failure("未能恢复旧提醒。")
                    }
                }
            } catch {
                throw Failure("定时提醒更新失败，原任务未能恢复。请重新保存设置。")
            }
            throw error
        }
    }
}
