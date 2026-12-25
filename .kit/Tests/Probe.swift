import XCTest

final class Probe: XCTestCase {
  let base = "http://localhost:4555"
  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

  @discardableResult func http(_ path: String, _ body: Data? = nil, _ limit: Double = 20) -> String {
    var r = URLRequest(url: URL(string: base + path)!); r.timeoutInterval = limit
    if let body { r.httpMethod = "POST"; r.httpBody = body }
    var out = ""; let s = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: r) { d, _, _ in out = String(data: d ?? Data(), encoding: .utf8) ?? ""; s.signal() }.resume()
    s.wait(); return out
  }
  func note(_ t: String) { http("/log", Data(("# " + t).utf8)) }
  var snaps = false
  func shot(_ n: String) { if snaps { http("/snap?n=" + n, nil, 70); return }; http("/shot?n=" + n, XCUIScreen.main.screenshot().pngRepresentation) }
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

  func add(_ page: String, _ title: String) -> Bool {
    if XCUIDevice.shared.orientation != .portrait && board.frame.width > board.frame.height { XCUIDevice.shared.orientation = .portrait }
    safari.launch(); Thread.sleep(forTimeInterval: 2)
    safari.open(URL(string: base + page)!); Thread.sleep(forTimeInterval: 4)
    for n in ["Continue", "Not Now", "Close"] { if let e = find(safari, [n], 0.8), e.isHittable { e.tap(); Thread.sleep(forTimeInterval: 1) } }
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
      if let e = find(board, [title], 1), e.isHittable { note("open icon \(e.label)"); e.tap(); Thread.sleep(forTimeInterval: wait); return }
      if i < 5 { board.swipeLeft(); Thread.sleep(forTimeInterval: 1) }
    }
    note("no icon"); dump(board, "fail-icon")
  }
  func quit() {
    // The web app's own process is Web.app; the switcher would do as well, but this is quicker.
    XCUIApplication(bundleIdentifier: "com.apple.webapp").terminate(); Thread.sleep(forTimeInterval: 1.5)
  }
  /// Tap the middle of everything the page says it has, and fixed points; the marks show where each one landed.
  func touches(_ tag: String) {
    cmd("clear", 0.5); http("/rects", Data("[]".utf8)); cmd("rects", 0.8)
    var pts: [(String, Double, Double)] = []
    if let d = http("/getrects").data(using: .utf8), let a = try? JSONSerialization.jsonObject(with: d) as? [[Any]] {
      for r in a { if let n = r[0] as? String, let x = (r[1] as? NSNumber)?.doubleValue, let y = (r[2] as? NSNumber)?.doubleValue { pts.append((n, x, y)) } }
    }
    pts += [("p1", 300, 12), ("p2", 300, 200), ("p3", 300, 381)]
    for (n, x, y) in pts {
      note("TAP \(tag) \(n) \(Int(x)),\(Int(y))")
      board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap(); Thread.sleep(forTimeInterval: 0.25)
    }
    state(tag + "-after"); shot(tag)
  }
  func pull(_ x: Double, _ a: Double, _ b: Double) {
    let o = board.coordinate(withNormalizedOffset: .zero)
    o.withOffset(CGVector(dx: x, dy: a)).press(forDuration: 0.05, thenDragTo: o.withOffset(CGVector(dx: x, dy: b))); Thread.sleep(forTimeInterval: 0.6)
  }
  func round(_ tag: String) { state(tag); note("GAP \(tag) = \(gap())"); touches(tag); pull(260, 330, 90); touches(tag + "-pulled") }

  func run(_ page: String, _ title: String) {
    note("=== \(title)"); safari.launch(); Thread.sleep(forTimeInterval: 40)
    var ok = false
    for _ in 0..<5 where !ok { ok = add(page + "add.html", title) }
    if !ok { return }
    XCUIDevice.shared.orientation = .portrait; home(); open(title, 9)
    turn(.landscapeLeft, 9); round("1-turned")
    turn(.portrait, 4); turn(.landscapeRight, 9); round("2-again")
    home(); open(title, 7); round("3-returned")
    quit(); home(); open(title, 12); round("4-opened-sideways")
    turn(.landscapeLeft, 7); round("5-flipped")
    XCUIDevice.shared.orientation = .portrait; quit(); home(); open(title, 0.5); turn(.landscapeLeft, 14); round("6-turned-at-once")
    turn(.portrait); quit(); home()
  }

  func testAll() {
    continueAfterFailure = true
    for p in http("/pages").split(separator: ",").map(String.init) { let t = p.split(separator: "="); run(String(t[1]), String(t[0])) }
    note("end")
  }
}
