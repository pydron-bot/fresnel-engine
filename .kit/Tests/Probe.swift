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
    dump(safari, "sheet-" + title)
    let row = safari.cells.matching(NSPredicate(format: "identifier == %@", "actionGroupCell"))
    for i in 0..<8 {
      if let e = find(safari, ["Add to Home Screen"], 1), e.isHittable { break }
      if let m = find(safari, ["View More", "Edit Actions…"], 0.4), m.isHittable { note("view more"); m.tap(); Thread.sleep(forTimeInterval: 1.5); dump(safari, "more-\(i)-" + title); continue }
      let more = row.matching(NSPredicate(format: "label ==[c] %@", "More")).firstMatch
      if more.exists, more.isHittable { note("more of the row"); more.tap(); Thread.sleep(forTimeInterval: 1.5); dump(safari, "more-\(i)-" + title); continue }
      if row.count > 0, i % 2 == 0 || i < 3 { note("row \(row.allElementsBoundByIndex.map { $0.label })"); row.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 2.5, dy: 0.5)).press(forDuration: 0.05, thenDragTo: row.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))) } else { safari.swipeUp() }
      Thread.sleep(forTimeInterval: 1)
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
  func ask(_ c: String, _ w: Double = 0.35) { http("/cmd?c=" + c); Thread.sleep(forTimeInterval: w) }
  func poke(_ x: Double, _ y: Double, _ w: Double) {
    if way >= 0 { syn([[0, x, y, 0.04]], w) } else { board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap(); Thread.sleep(forTimeInterval: w) }
  }
  /// Touch three known points of the glass. True when each arrived where it was.
  @discardableResult func check(_ tag: String, _ quick: Bool = false) -> Bool {
    note("CHECK \(tag)"); http("/forget"); poke(500, 200, 0.3)
    var p = http("/last").split(separator: ",").compactMap { Double($0) }
    if p.count == 2, p[0] < 0 { Thread.sleep(forTimeInterval: 0.7); p = http("/last").split(separator: ",").compactMap { Double($0) } }
    let off = p.count == 2 ? p[1] - 200 : 999, side = p.count == 2 ? p[0] - 500 : 999
    note("OFFSET \(tag) x \(side) y \(off)")
    if quick { return abs(off) < 2 }
    ask("ask"); poke(185, 30, 0.35); poke(185, 92, 0.35)
    if abs(off) >= 2 { shot("off-" + tag) }
    return abs(off) < 2
  }
  var first = 0
  func repair(_ tag: String) {
    shot("bad-" + tag); let all = ["top", "nudge", "nomin", "toggle", "scale", "reflow"]
    for i in 0..<all.count { let c = all[(first + i) % all.count]; ask(c, 1.5); if check(tag + "-after-" + c) { note("REPAIRED \(tag) by \(c)"); break } }
    first += 1
  }
  func after(_ tag: String, _ o: UIDeviceOrientation) {
    note("turn \(o.rawValue)"); XCUIDevice.shared.orientation = o
    Thread.sleep(forTimeInterval: 0.3); check(tag + "-0.3s", true); Thread.sleep(forTimeInterval: 0.4); check(tag + "-1s", true)
    Thread.sleep(forTimeInterval: 1.6); check(tag + "-3s", true); Thread.sleep(forTimeInterval: 6); let ok = check(tag + "-10s"); shot(tag)
    if !ok { repair(tag) }
  }
  func story(_ v: String, _ title: String) {
    http("/mode?m=" + v); let t = title + "-" + v
    turn(.landscapeLeft, 2); open(title, 10); if way < 0 { aim() }
    check(t + "-opened-sideways")
    for i in 1...3 { turn(.portrait, i == 2 ? 1.2 : 5); if i == 1 { ask("ask"); shot(t + "-upright") }; after(t + "-back\(i)", .landscapeLeft) }
    turn(.portrait, 4); home(); open(title, 5); after(t + "-from-background", .landscapeLeft)
    turn(.portrait); quit(); home(); open(title, 8); after(t + "-opened-upright", .landscapeLeft)
    turn(.portrait, 3); let was = way; way = was == 3 ? 4 : was == 4 ? 3 : was; after(t + "-other-way", .landscapeRight); way = was
    turn(.portrait); quit(); home()
  }
  func testAll() {
    continueAfterFailure = true
    safari.launch(); Thread.sleep(forTimeInterval: 25)
    for p in http("/pages").split(separator: ",").map(String.init) {
      let t = p.split(separator: "="); let title = String(t[0]); var ok = false
      for _ in 0..<5 where !ok { ok = add("/" + title.lowercased() + "/add.html", title) }
      XCUIDevice.shared.orientation = .portrait; home()
      for v in t[1].split(separator: "+").map(String.init) where ok { story(v, title) }
    }
    note("the end")
  }
}
