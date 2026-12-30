// swiftc mac/DailySchedule.swift scripts/DailyScheduleTest.swift -o .work/test-daily
// No real launchd job, bundle, or app preferences are touched.
import Foundation

@main
enum DailyScheduleTest {
    static func main() throws {
        for bad in ["", "7:05", "24:00", "00:60", "１２:１５", "-1:25", "11：30", "09:15 "] {
            precondition(DailySchedule(bad, enabled:true) == nil)
        }
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:directory) }
        let file = directory.appendingPathComponent(DailySchedule.label + ".plist")
        let app = directory.appendingPathComponent("Test 测试.app")
        var loaded = false
        var calls: [String] = []
        var failNext = false
        var owned = false
        func run(_ arguments:[String]) -> String? {
            calls.append(arguments[0])
            switch arguments[0] {
            case "print": return loaded ? (owned ? "  pid = \(getpid())\n" : "loaded") : nil
            case "bootstrap":
                precondition(!loaded && arguments.last == file.path)
                if failNext {failNext = false;return nil}
                loaded = true
            case "bootout":
                precondition(loaded && arguments.last!.hasSuffix("/"+DailySchedule.label))
                loaded = false
            default: fatalError("Unexpected command")
            }
            return ""
        }
        func update(_ text:String, _ enabled:Bool = true, force:Bool = false) throws {
            calls.removeAll()
            try DailySchedule(text, enabled:enabled)!.sync(directory:directory,app:app,force:force,run:run)
        }
        func verify(_ hour:Int, _ minute:Int, _ enabled:Bool = true) throws {
            let p = try PropertyListSerialization.propertyList(from:Data(contentsOf:file),format:nil) as! [String:Any]
            precondition(p["ProgramArguments"] as? [String] == ["/usr/bin/open","-g","-n",app.path,"--args","--daily"])
            precondition(p["StartCalendarInterval"] as? [String:Int] == ["Hour":hour,"Minute":minute])
            precondition(p["Disabled"] as? Bool == !enabled && loaded == enabled)
        }
        try update("11:00")
        try verify(11,0)
        try update("11:00")
        precondition(calls == ["print"])
        try update("00:00")
        precondition(calls == ["print","bootout","bootstrap"])
        try verify(0,0)
        failNext = true
        do {try update("08:09");fatalError("Expected a registration error")}
        catch is DailySchedule.Failure {}
        precondition(calls == ["print","bootout","bootstrap","bootstrap"])
        try verify(0,0)
        owned = true
        do {try update("12:59");fatalError("Expected the legacy app guard")}
        catch is DailySchedule.Failure {}
        precondition(calls == ["print"])
        try verify(0,0)
        owned = false
        try update("23:59",false)
        try verify(23,59,false)
        try update("23:59")
        try verify(23,59)
        try update("23:59",force:true)
        precondition(calls == ["print","bootout","bootstrap"])
        print("DailySchedule tests passed")
    }
}
