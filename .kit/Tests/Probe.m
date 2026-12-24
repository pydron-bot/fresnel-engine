#import <XCTest/XCTest.h>
// Two real fingers in the simulator: XCTest's own event records (as WebDriverAgent uses them).
@interface XCPointerEventPath : NSObject
- (instancetype)initForTouchAtPoint:(CGPoint)p offset:(double)t;
- (void)moveToPoint:(CGPoint)p atOffset:(double)t;
- (void)liftUpAtOffset:(double)t;
@end
@interface XCSynthesizedEventRecord : NSObject
- (instancetype)initWithName:(NSString *)n interfaceOrientation:(long long)o;
- (void)addPointerEventPath:(XCPointerEventPath *)p;
- (BOOL)synthesizeWithError:(NSError **)e;
@end
@interface Probe : XCTestCase @end
@implementation Probe { double ox, oy; NSString *base; }
- (NSString *)http:(NSString *)path body:(NSString *)body {
  NSMutableURLRequest *r = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:[@"http://localhost:4555" stringByAppendingString:path]]];
  r.timeoutInterval = 25; if (body) { r.HTTPMethod = @"POST"; r.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding]; }
  __block NSString *out = @""; dispatch_semaphore_t s = dispatch_semaphore_create(0);
  [[NSURLSession.sharedSession dataTaskWithRequest:r completionHandler:^(NSData *d, NSURLResponse *u, NSError *e) { if (d) out = [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] ?: @""; dispatch_semaphore_signal(s); }] resume];
  dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER); return out;
}
- (void)note:(NSString *)t { [self http:@"/log" body:[@"# " stringByAppendingString:t]]; }
- (NSString *)js:(NSString *)code { return [self http:@"/eval" body:code]; }
- (void)shot:(NSString *)n { NSMutableURLRequest *r = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:[@"http://localhost:4555/shot?n=" stringByAppendingString:n]]]; r.HTTPMethod = @"POST"; r.HTTPBody = XCUIScreen.mainScreen.screenshot.PNGRepresentation;
  dispatch_semaphore_t s = dispatch_semaphore_create(0); [[NSURLSession.sharedSession dataTaskWithRequest:r completionHandler:^(NSData *d, NSURLResponse *u, NSError *e) { dispatch_semaphore_signal(s); }] resume]; dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER); }
- (void)rest:(double)t { [NSThread sleepForTimeInterval:t]; }
// Fingers as "t,x,y t,x,y ... up" in page points; ! in front: screen points.
- (void)fingers:(NSArray<NSString *> *)fs {
  XCSynthesizedEventRecord *rec = [[NSClassFromString(@"XCSynthesizedEventRecord") alloc] initWithName:@"fingers" interfaceOrientation:1];
  for (NSString *f0 in fs) {
    BOOL raw = [f0 hasPrefix:@"!"]; NSString *f = raw ? [f0 substringFromIndex:1] : f0; XCPointerEventPath *p = nil; double t = 0;
    for (NSString *w in [f componentsSeparatedByString:@" "]) {
      NSArray *n = [w componentsSeparatedByString:@","]; if (n.count < 3) { t = [n[0] doubleValue]; continue; }
      t = [n[0] doubleValue]; CGPoint c = CGPointMake([n[1] doubleValue] + (raw ? 0 : ox), [n[2] doubleValue] + (raw ? 0 : oy));
      if (!p) p = [[NSClassFromString(@"XCPointerEventPath") alloc] initForTouchAtPoint:c offset:t]; else [p moveToPoint:c atOffset:t];
    }
    [p liftUpAtOffset:t]; [rec addPointerEventPath:p];
  }
  NSError *e = nil; BOOL ok = [rec synthesizeWithError:&e]; if (!ok) [self note:[NSString stringWithFormat:@"synthesize failed %@", e]];
}
- (void)start:(NSString *)name screen:(NSString *)screen {
  [self note:[@"=== " stringByAppendingString:name]];
  [self js:[NSString stringWithFormat:@"lab.start('%@')", screen]]; [self rest:0.4];
}
- (void)end:(NSString *)name {
  [self rest:0.6]; [self js:[NSString stringWithFormat:@"lab.state('%@ all up')", name]];
  [self fingers:@[@"0,100,560 0.1,100,520 0.6,100,500 0.7"]]; [self rest:0.4];
  [self js:[NSString stringWithFormat:@"lab.state('%@ pressed again')", name]];
}
- (void)testAll {
  self.continueAfterFailure = YES;
  XCUIApplication *safari = [[XCUIApplication alloc] initWithBundleIdentifier:@"com.apple.mobilesafari"];
  XCUIApplication *board = [[XCUIApplication alloc] initWithBundleIdentifier:@"com.apple.springboard"];
  XCUIDevice.sharedDevice.orientation = UIDeviceOrientationPortrait;
  for (NSString *v in [[self http:@"/pages" body:nil] componentsSeparatedByString:@","]) {
    NSArray *kv = [v componentsSeparatedByString:@"="]; NSString *url = [v substringFromIndex:[kv[0] length] + 1]; [self note:[@"######## " stringByAppendingString:v]]; [self http:[NSString stringWithFormat:@"/use?p=%@", [NSURL URLWithString:url].port] body:nil];
    [safari launch]; [self rest:2]; [safari openURL:[NSURL URLWithString:url]]; [self rest:8];
    for (NSString *b in @[@"Continue", @"Not Now", @"Close"]) { XCUIElement *q = safari.buttons[b]; if (q.exists && q.hittable) { [q tap]; [self rest:1]; } }
    for (int i = 0; i < 20 && ![[self js:@"!!window.lab"] isEqual:@"true"]; i++) [self rest:3];
    [self js:@"history.pushState(1,'','?a=1'),history.pushState(2,'',location.href+'&b=1')"];
    ox = oy = 0; [self js:@"lab.start('hud-foot')"]; [self fingers:@[@"0,200,500 0.08"]]; [self rest:0.5];
    NSArray *c = [[self js:@"lab.lastDown"] componentsSeparatedByString:@","]; if (c.count < 2) { [self note:@"no calibration"]; [self shot:@"nocal"]; continue; }
    ox = 200 - [c[0] doubleValue]; oy = 500 - [c[1] doubleValue]; [self note:[NSString stringWithFormat:@"page begins at %.1f %.1f", ox, oy]]; [self shot:[@"page-" stringByAppendingString:kv[0]]];
    double sx = [[self js:@"lab.at('.hud-pause')[0]"] doubleValue], sy = [[self js:@"lab.at('.hud-pause')[1]"] doubleValue], tx = [[self js:@"lab.at('#talk-btn')[0]"] doubleValue], ty = [[self js:@"lab.at('#talk-btn')[1]"] doubleValue], fx = [[self js:@"lab.at('.btn-fire')[0]"] doubleValue], fy = [[self js:@"lab.at('.btn-fire')[1]"] doubleValue];
    NSString *(^F)(NSString *, ...) = ^(NSString *f, ...) { va_list a; va_start(a, f); NSString *s = [[NSString alloc] initWithFormat:f arguments:a]; va_end(a); return s; };
    NSString *hold = @"0,100,520 0.1,105,470 0.5,106,460 1.2,107,458 1.6";
    [self start:@"drag" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.1,105,470 0.6,106,460 0.7"]]; [self end:@"drag"];
    [self start:@"lift-on-pause" screen:@"hud-foot"]; [self fingers:@[F(@"0,100,520 0.2,105,300 0.5,%f,%f 0.9", sx, sy)]]; [self end:@"lift-on-pause"];
    [self start:@"second-on-talk" screen:@"hud-foot"]; [self fingers:@[hold, F(@"0.5,%f,%f 0.6", tx, ty)]]; [self end:@"second-on-talk"];
    [self start:@"second-on-talk-longer" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.1,105,470 0.8", F(@"0.5,%f,%f 0.7,%f,%f 1.6", tx, ty, tx + 40, ty + 60)]]; [self end:@"second-on-talk-longer"];
    [self start:@"one-frame" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.2,100,470 0.6", @"0,180,560 0.2,180,520 0.6"]]; [self end:@"one-frame"];
    [self start:@"both-halves" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.2,100,470 0.6", @"0,300,400 0.2,320,420 0.6"]]; [self end:@"both-halves"];
    [self start:@"pinch-on-choice" screen:@"talk"]; { double cx = [[self js:@"lab.at('.talk-choices button')[0]"] doubleValue], cy = [[self js:@"lab.at('.talk-choices button')[1]"] doubleValue]; [self fingers:@[@"0,100,520 0.1,105,470 1.2,60,540 1.6", F(@"0.4,%f,%f 1.2,%f,%f 1.5", cx, cy, cx + 60, cy - 50)]]; } [self end:@"pinch-on-choice"];
    [self start:@"fire-icon-replaced" screen:@"hud-foot"]; [self js:@"setTimeout(()=>screens.pad.setWeapon('pistol',true,false),400)"]; [self fingers:@[F(@"0,%f,%f 1.0,%f,%f 1.4", fx, fy, fx + 4, fy + 2)]]; [self end:@"fire-icon-replaced"];
    [self start:@"layer-hidden" screen:@"hud-foot"]; [self js:@"setTimeout(()=>document.body.dataset.scene='pause',900),setTimeout(()=>document.body.dataset.scene='play',2600)"]; [self fingers:@[hold]]; [self rest:1.5]; [self end:@"layer-hidden"];
    [self start:@"button-vanishes" screen:@"hud-foot"]; [self js:@"setTimeout(()=>document.body.dataset.foot='0',400)"]; [self fingers:@[F(@"0,%f,%f 0.8,%f,%f 1.2,120,520 1.5", tx, ty, tx, ty + 80)]]; [self end:@"button-vanishes"]; [self js:@"document.body.dataset.foot='1'"];
    [self start:@"slow-page" screen:@"hud-foot"]; [self js:@"setTimeout(()=>{const t=performance.now();while(performance.now()-t<3000);},500)"]; [self fingers:@[@"0,100,520 0.1,105,470 0.9", @"1.2,150,560 1.3,160,520 1.7"]]; [self rest:2.5]; [self end:@"slow-page"];
    [self start:@"slow-frames" screen:@"hud-foot"]; [self js:@"lab.busy(1)"]; [self fingers:@[@"0,100,520 0.1,105,470 0.3", @"0.4,150,560 0.5,160,520 0.62", F(@"0.45,%f,%f 0.55", tx, ty), @"0.7,120,540 0.8,130,500 1.0"]]; [self js:@"lab.busy(0)"]; [self end:@"slow-frames"];
    [self start:@"long-rest" screen:@"hud-foot"]; [self fingers:@[F(@"0,%f,%f 0.2,%f,%f 4.0", sx - 34, sy + 30, sx - 34, sy + 10)]]; [self end:@"long-rest"];
    [self start:@"alert" screen:@"hud-foot"]; [self js:@"setTimeout(()=>alert('hello'),700)"]; [self fingers:@[hold]]; [self rest:1]; { XCUIElement *q = safari.buttons[@"Close"]; if (!q.exists) q = safari.buttons[@"OK"]; if (q.exists) [q tap]; else { [self note:@"no alert button"]; [self shot:@"alert"]; } } [self end:@"alert"];
    [self start:@"edge-left" screen:@"hud-foot"]; [self fingers:@[@"0,1,500 0.3,60,500 0.6,90,480 0.9"]]; [self rest:1]; [self end:@"edge-left"];
    [self start:@"held-and-top-swipe" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.1,105,470 1.0,106,468 2.2", @"!0.6,60,1 0.75,60,200 0.95,60,600 1.2"]]; [self rest:1]; [self shot:@"top"]; [self js:@"lab.state('after the swipe')"]; [self fingers:@[@"!0,200,845 0.15,200,500 0.3,200,100 0.4"]]; [self rest:1.5]; if (safari.state != XCUIApplicationStateRunningForeground) { [safari activate]; [self rest:1.5]; } [self end:@"held-and-top-swipe"];
    [self start:@"held-and-control-centre" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.1,105,470 1.0,106,468 2.2", @"!0.6,380,1 0.75,380,200 0.95,380,600 1.2"]]; [self rest:1]; [self js:@"lab.state('after the swipe')"]; [self shot:@"cc"]; [self fingers:@[@"!0,200,845 0.15,200,500 0.3,200,100 0.4"]]; [self rest:1.5]; if (safari.state != XCUIApplicationStateRunningForeground) { [safari activate]; [self rest:1.5]; } [self end:@"held-and-control-centre"];
    [self start:@"held-and-home" screen:@"hud-foot"]; [self fingers:@[@"0,100,520 0.1,105,470 1.0,106,468 1.8", @"!0.6,250,850 0.7,250,700 0.85,250,300 1.0"]]; [self rest:2]; [self note:F(@"safari state %ld", (long)safari.state)]; [safari activate]; [self rest:2]; [self end:@"held-and-home"];
    [self start:@"held-and-home-button" screen:@"hud-foot"]; dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_global_queue(0, 0), ^{ [XCUIDevice.sharedDevice pressButton:XCUIDeviceButtonHome]; }); [self fingers:@[@"0,100,520 0.1,105,470 2.5"]]; [self rest:2]; [safari activate]; [self rest:2]; [self end:@"held-and-home-button"];
    [safari terminate]; (void)board;
  }
  [self note:@"end"];
}
@end
