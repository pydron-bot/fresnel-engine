import XCTest

final class Probe: XCTestCase {
  let base = "http://localhost:4555"
  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

  @discardableResult func http(_ path: String, _ body: Data? = nil) -> String {
    var r = URLRequest(url: URL(string: base + path)!); r.timeoutInterval = 20
    if let body { r.httpMethod = "POST"; r.httpBody = body }
    var out = ""; let s = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: r) { d, _, _ in out = String(data: d ?? Data(), encoding: .utf8) ?? ""; s.signal() }.resume()
    s.wait(); return out
  }
  func note(_ t: String) { http("/log", Data(("# " + t).utf8)) }
  func shot(_ n: String) { http("/shot?n=" + n, XCUIScreen.main.screenshot().pngRepresentation) }
  func cmd(_ c: String, _ wait: Double = 0.8) { http("/cmd?c=" + c); Thread.sleep(forTimeInterval: wait) }
  func gap() -> Double { Double(http("/gap")) ?? 0 }
  func turn(_ o: UIDeviceOrientation, _ wait: Double = 2.5) { note("turn \(o.rawValue)"); XCUIDevice.shared.orientation = o; Thread.sleep(forTimeInterval: wait) }
  func state(_ n: String) { cmd("say:" + n, 0.6) }

  func find(_ app: XCUIApplication, _ names: [String], _ wait: Double = 6) -> XCUIElement? {
    let end = Date().addingTimeInterval(wait)
    repeat {
      for n in names {
        let p = NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", n, n)
        for q in [app.buttons, app.cells, app.staticTexts, app.icons, app.menuItems, app.otherElements] {
          let e = q.matching(p).firstMatch
          if e.exists { return e }
        }
      }
      Thread.sleep(forTimeInterval: 0.4)
    } while Date() < end
    return nil
  }
  @discardableResult func press(_ app: XCUIApplication, _ names: [String], _ wait: Double = 6) -> Bool {
    guard let e = find(app, names, wait) else { note("not found: \(names)"); return false }
    note("press \(e.label) hittable \(e.isHittable)")
    if e.isHittable { e.tap() } else { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
    Thread.sleep(forTimeInterval: 1.2); return true
  }
  func dump(_ app: XCUIApplication, _ n: String) { http("/dump?n=" + n, Data(app.debugDescription.utf8)); shot(n) }

  /// Add the page that is open in Safari to the Home Screen.
  func addOpen(_ title: String) -> Bool {
    if find(safari, ["Share", "ShareButton"], 2) == nil { press(safari, ["More", "MoreMenuButton", "PageFormatMenuButton", "Page Menu"], 3) }
    guard press(safari, ["Share", "ShareButton"], 4) else { dump(safari, "fail-share"); return false }
    Thread.sleep(forTimeInterval: 2)
    for _ in 0..<5 {
      if let e = find(safari, ["Add to Home Screen"], 1.5), e.isHittable { break }
      if let m = find(safari, ["More", "View More", "Edit Actions…"], 0.5), m.isHittable, find(safari, ["Add to Home Screen"], 0.3) == nil { m.tap(); Thread.sleep(forTimeInterval: 1.5); continue }
      safari.swipeUp(); Thread.sleep(forTimeInterval: 1)
    }
    guard press(safari, ["Add to Home Screen"], 3) else { dump(safari, "fail-add"); return false }
    Thread.sleep(forTimeInterval: 2); shot("add-sheet-" + title)
    guard press(safari, ["Add"], 5) else { dump(safari, "fail-add2"); return false }
    Thread.sleep(forTimeInterval: 3); return true
  }
  func home() { XCUIDevice.shared.press(.home); Thread.sleep(forTimeInterval: 2) }
  func open(_ title: String, _ wait: Double = 4) {
    for i in 0..<6 {
      if let e = find(board, [title], 1), e.isHittable { note("open icon \(e.label)"); e.tap(); if wait > 0 { Thread.sleep(forTimeInterval: wait) }; return }
      if i < 5 { board.swipeLeft(); Thread.sleep(forTimeInterval: 1) }
    }
    note("no icon"); dump(board, "fail-icon")
  }
  func quit() {
    // The web app's own process is Web.app; the switcher would do as well, but this is quicker.
    XCUIApplication(bundleIdentifier: "com.apple.webapp").terminate(); Thread.sleep(forTimeInterval: 1.5)
  }
  /// Wait until the page says `key` is `value`; false after `secs`.
  @discardableResult func until(_ key: String, _ value: String, _ secs: Double) -> Bool {
    let end = Date().addingTimeInterval(secs)
    while Date() < end { if http("/get?k=" + key) == value { return true }; Thread.sleep(forTimeInterval: 1) }
    note("NEVER \(key)=\(value) in \(secs) s, it is \(http("/get?k=" + key))"); return false
  }
  /// Open from the Home Screen and keep what is on the screen in the first seconds.
  func launch(_ title: String, _ tag: String) {
    http("/clear"); open(title, 0.05)
    for i in 0..<7 { shot(tag + "-launch\(i)"); Thread.sleep(forTimeInterval: 0.12) }
  }
  func check(_ tag: String) { state(tag); shot(tag); note("RESULT \(tag) gap=\(http("/get?k=gap")) ready=\(http("/get?k=ready")) offline=\(http("/get?k=offline")) mode=\(http("/get?k=mode")) probe=\(http("/get?k=foundProbe"))") }

  func run(_ page: String, _ title: String) {
    note("=== \(title) \(page)")
    XCUIDevice.shared.orientation = .portrait
    // The simulator has no fast graphics: in Safari the page starts without any, or its Share sheet never opens.
    http("/draw?on=0"); safari.launch(); Thread.sleep(forTimeInterval: 30)
    var added = false
    for i in 0..<5 where !added {
      http("/clear"); safari.open(URL(string: base + page)!); until("ready", "true", 60); Thread.sleep(forTimeInterval: 2)
      for n in ["Continue", "Not Now", "Close"] { if let e = find(safari, [n], 0.8), e.isHittable { e.tap(); Thread.sleep(forTimeInterval: 1) } }
      if i == 0 { check("1-safari-upright") }
      added = addOpen(title)
      if added {
        Thread.sleep(forTimeInterval: 6); home(); home()
        for _ in 0..<3 { if find(board, [title], 4) != nil { break }; board.swipeLeft(); Thread.sleep(forTimeInterval: 1.5) }
        if find(board, [title], 1) == nil { note("not added"); shot("lost-icon"); added = false }
        home(); if !added { safari.activate(); Thread.sleep(forTimeInterval: 3) }
      }
    }
    guard added else { return }
    safari.terminate(); home(); shot("4-home-screen")
    http("/draw?on=1")
    launch(title, "5-first"); until("ready", "true", 200); Thread.sleep(forTimeInterval: 5); check("6-app-upright")
    turn(.landscapeLeft, 5); check("7-app-turned"); turn(.portrait, 4)
    until("offline", "ready", 420); check("8-app-stored")
    quit(); http("/net?on=0"); home()
    launch(title, "9-offline"); until("ready", "true", 200); Thread.sleep(forTimeInterval: 5); check("10-offline-upright")
    turn(.landscapeRight, 5); check("11-offline-turned")
    quit(); home(); http("/clear"); open(title, 8); until("ready", "true", 200); Thread.sleep(forTimeInterval: 5); check("12-offline-opened-sideways")
    turn(.portrait); quit(); http("/net?on=1")
  }
  /// Upright, one page: how tall is it, and what does the cure do there? Nothing is drawn.
  func layout(_ page: String, _ title: String) {
    note("=== layout \(title) \(page)"); XCUIDevice.shared.orientation = .portrait
    http("/draw?on=0"); http("/clear"); safari.launch(); Thread.sleep(forTimeInterval: 5)
    var added = false
    for _ in 0..<5 where !added {
      safari.open(URL(string: base + page)!); until("ready", "true", 60); Thread.sleep(forTimeInterval: 2)
      for n in ["Continue", "Not Now", "Close"] { if let e = find(safari, [n], 0.8), e.isHittable { e.tap(); Thread.sleep(forTimeInterval: 1) } }
      added = addOpen(title)
    }
    Thread.sleep(forTimeInterval: 6); home(); http("/clear"); open(title, 12); check(title + "-1-upright")
    turn(.landscapeLeft, 5); check(title + "-3-turned"); turn(.portrait, 5); check(title + "-4-upright-again")
    quit(); home(); launch(title, title + "-6"); Thread.sleep(forTimeInterval: 10); check(title + "-6-second-launch")
    quit(); home(); turn(.landscapeRight); http("/clear"); open(title, 10); check(title + "-7-opened-sideways"); turn(.portrait, 5); check(title + "-8-turned-upright"); quit(); home()
  }
  func testAll() {
    continueAfterFailure = true
    for p in (http("/pages")).split(separator: ",").map(String.init) { let t = p.split(separator: "="); if t[1].contains("/v") { layout(String(t[1]), String(t[0])) } else { run(String(t[1]), String(t[0])) } }
    note("end")
  }
}
