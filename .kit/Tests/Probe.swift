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
    XCUIDevice.shared.orientation = .portrait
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
  /// Touch known screen points (portrait-independent: measured on the screen as it is held now).
  func touches(_ tag: String) {
    let f = board.frame; note("touches \(tag) board \(f)")
    for (x, y) in [(300.0, 20.0), (300.0, 80.0), (300.0, 200.0), (300.0, 380.0)] where y < f.height {
      note("touch at \(x),\(y)")
      board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap(); Thread.sleep(forTimeInterval: 0.5)
    }
  }
  /// If the strip is there now: look at it, try what may remove it, one cure at a time.
  var plain = false
  func cures(_ tag: String) {
    if plain { Thread.sleep(forTimeInterval: 1.5) }
    state(tag); shot(tag)
    let g = gap(); note("GAP \(tag) = \(g)")
    if g < 1 || plain { return }
    touches(tag)
    for c in ["over", "overabs", "tall"] { cmd(c); state(tag + "-" + c); shot(tag + "-" + c); if c == "over" { touches(tag + "-over") }; cmd("plain") }
    state(tag + "-plain")
    cmd("scroll"); state(tag + "-scroll"); cmd("rewrite"); state(tag + "-rewrite"); note("GAP after rewrite = \(gap())")
    cmd("frame"); state(tag + "-frame"); note("GAP after frame = \(gap())")
    cmd("toggle", 1.5); state(tag + "-toggle"); shot(tag + "-toggle"); note("GAP after toggle = \(gap())")
    touches(tag + "-toggle")
  }

  var at = CGPoint.zero
  func tapIcon(_ title: String) -> Bool {
    for i in 0..<10 {
      let e = board.icons[title].firstMatch
      if e.exists, e.frame.width > 10, e.frame.midX > 0, e.frame.midX < board.frame.width { at = CGPoint(x: e.frame.midX, y: e.frame.midY); break }
      if at != .zero { break }
      if i > 1 && i % 2 == 0 { board.swipeLeft() }
      Thread.sleep(forTimeInterval: 1.5)
    }
    if at == .zero { note("no icon"); return false }
    board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: at.x, dy: at.y)).tap(); return true
  }
  func look(_ n: String) { state(n); note("GAP \(n) = \(gap())") }
  func run(_ page: String, _ title: String) {
    note("=== \(title)"); safari.launch(); Thread.sleep(forTimeInterval: 60)
    var ok = false
    for _ in 0..<5 where !ok { ok = add(page, title) }
    if !ok { return }
    var n = 0
    for _ in 0..<3 { for d in [0.0, 0.5, 1.0, 1.5] { for m in ["off", "on"] {
      n += 1
      XCUIDevice.shared.orientation = .portrait; quit(); home(); http("/mode?m=" + m)
      if !tapIcon(title) { continue }
      Thread.sleep(forTimeInterval: d); XCUIDevice.shared.orientation = n % 4 < 2 ? .landscapeLeft : .landscapeRight
      for _ in 0..<40 { if http("/ready") == "1" { break }; Thread.sleep(forTimeInterval: 0.5) }
      Thread.sleep(forTimeInterval: 6); let t = "\(m)-\(n)-after-\(d)"; look(t)
      if n <= 8 || gap() > 0 { shot(t) }
    } } }
  }

  /// Sideways until the loading screen is gone (or four minutes), then a picture.
  func played(_ tag: String) {
    for _ in 0..<24 { Thread.sleep(forTimeInterval: 10); state(tag); if http("/done") == "1" { break } }
    Thread.sleep(forTimeInterval: 6); cures(tag)
  }
  func game(_ page: String, _ title: String) {
    snaps = true
    guard add(page + "add.html", title) else { return }
    home(); open(title, 8); shot(title + "-1-upright")
    turn(.landscapeLeft, 5); played(title + "-2-turned")
    turn(.portrait, 6); turn(.landscapeRight, 6); cures(title + "-3-turned-again")
    quit(); home(); open(title, 8); played(title + "-4-opened-sideways")
    turn(.portrait); quit(); home()
  }

  func testAll() {
    continueAfterFailure = true
    let pages = (http("/pages")).split(separator: ",").map(String.init)
    for p in pages { let t = p.split(separator: "="); run(String(t[1]), String(t[0])) }
    note("end")
  }
}
