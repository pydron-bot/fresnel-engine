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
  func shot(_ n: String) { http("/shot?n=" + n, XCUIScreen.main.screenshot().pngRepresentation) }
  func turn(_ o: UIDeviceOrientation, _ wait: Double = 2.5) { note("turn \(o.rawValue)"); XCUIDevice.shared.orientation = o; Thread.sleep(forTimeInterval: wait) }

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
  var way = -1
  func syn(_ paths: [[Double]], _ wait: Double = 0.2) { if let e = Synth(paths.map { $0.map { NSNumber(value: $0) } }, way) { note("synth failed \(e)") }; Thread.sleep(forTimeInterval: wait) }
  /// Which way round the synthesizer counts here: the one whose touch arrives where it was meant.
  func aim() {
    for o in [1, 3, 4, 2] {
      http("/forget"); way = o; syn([[0, 300, 200, 0.05]], 0.7)
      let g = http("/last"); note("aim \(o) got \(g)")
      let p = g.split(separator: ",").compactMap { Double($0) }
      if p.count == 2, abs(p[0] - 300) < 4 { note("way \(o)"); return }
    }
    way = -1; note("no way")
  }
  func tap(_ tag: String, _ x: Double, _ y: Double) {
    note("TAP \(tag) \(x),\(y)"); board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap(); Thread.sleep(forTimeInterval: 0.2)
  }
  func down(_ tag: String, _ x: Double, _ ys: [Double]) { for y in ys { tap(tag, x, y) } }
  func scan(_ tag: String, full: Bool) {
    note("SCAN \(tag)"); Thread.sleep(forTimeInterval: 0.5); shot(tag)
    down(tag + "/view", 185, Array(stride(from: 2.0, through: 50, by: 4)))
    down(tag + "/pause", 185, [62, 70, 82, 94])
    if !full { down(tag + "/right", 700, Array(stride(from: 2.0, through: 34, by: 8))); return }
    down(tag + "/mid", 500, Array(stride(from: 1.0, through: 41, by: 2)))
    down(tag + "/right", 700, Array(stride(from: 2.0, through: 34, by: 4)))
    down(tag + "/bottom", 500, [392, 390, 386, 382, 378, 374, 370, 360, 350])
    for x in [1.0, 4, 8, 14, 20, 30, 822, 832, 838, 844, 848, 851] { tap(tag + "/side", x, 200) }
    aim(); if way < 0 { return }
    for y in [6.0, 12, 18, 24, 30, 40] { note("SYN \(tag)/short \(y)"); syn([[0, 185, y, 0.05]], 0.5) }
    for y in [6.0, 12, 18, 24, 30, 40] { note("SYN \(tag)/held \(y)"); syn([[0, 185, y, 0.35]], 0.5) }
    for y in [6.0, 12, 18, 24, 30, 40, 82] { note("SYN \(tag)/rolls-down-8 \(y)"); syn([[0, 185, y, 0.06, 185, y + 3, 0.1, 185, y + 6, 0.14, 185, y + 8, 0.18]], 0.6) }
    for y in [18.0, 24, 30, 40, 82] { note("SYN \(tag)/rolls-up-8 \(y)"); syn([[0, 185, y, 0.06, 185, y - 3, 0.1, 185, y - 6, 0.14, 185, y - 8, 0.18]], 0.6) }
    for y in [6.0, 12, 18, 24, 30, 40, 82] { note("SYN \(tag)/other-thumb-down \(y)"); syn([[0, 130, 300, 0.2, 140, 290, 0.8, 150, 280, 1.0], [0.4, 185, y, 0.5]], 0.6) }
    shot(tag + "-end")
  }

  func inSafari() {
    XCUIDevice.shared.orientation = .portrait; safari.launch(); Thread.sleep(forTimeInterval: 25); safari.open(URL(string: base + "/plain/")!); Thread.sleep(forTimeInterval: 6)
    for n in ["Continue", "Not Now", "Close"] { if let e = find(safari, [n], 0.8), e.isHittable { e.tap(); Thread.sleep(forTimeInterval: 1) } }
    turn(.landscapeLeft, 4); note("SCAN safari"); shot("safari")
    down("safari", 185, Array(stride(from: 2.0, through: 130, by: 8))); shot("safari-end"); turn(.portrait)
  }
  func run(_ page: String, _ title: String) {
    note("=== \(title)")
    var ok = false
    for _ in 0..<5 where !ok { ok = add(page + "add.html", title) }
    if !ok { return }
    XCUIDevice.shared.orientation = .portrait; home(); open(title, 9)
    if title != "Fix" { down(title + "-upright", 330, Array(stride(from: 2.0, through: 90, by: 8))) }
    turn(.landscapeLeft, 9); scan(title + "-turned", full: title == "Fix")
    if title == "Plain" { turn(.portrait); quit(); home(); return }
    turn(.landscapeRight, 6); scan(title + "-flipped", full: false)
    quit(); home(); open(title, 12); scan(title + "-opened-sideways", full: title == "Fix")
    home(); open(title, 7); scan(title + "-returned", full: false)
    turn(.portrait); quit(); home()
  }

  func testAll() {
    continueAfterFailure = true
    inSafari()
    for p in http("/pages").split(separator: ",").map(String.init) { let t = p.split(separator: "="); run(String(t[1]), String(t[0])) }
    note("the end")
  }
}
