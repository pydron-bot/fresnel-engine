#import "Bridge.h"
@protocol PPath - (id)initForTouchAtPoint:(CGPoint)p offset:(double)o; - (void)moveToPoint:(CGPoint)p atOffset:(double)o; - (void)liftUpAtOffset:(double)o; @end
@protocol PRec - (id)initWithName:(NSString *)n interfaceOrientation:(NSInteger)o; - (void)addPointerEventPath:(id)p; - (BOOL)synthesizeWithError:(NSError **)e; @end
NSString *Synth(NSArray<NSArray<NSNumber *> *> *paths, NSInteger orientation) {
  @try {
    Class R = NSClassFromString(@"XCSynthesizedEventRecord"), Q = NSClassFromString(@"XCPointerEventPath");
    if (!R || !Q) return @"no class";
    id<PRec> rec = [(id<PRec>)[R alloc] initWithName:@"touch" interfaceOrientation:orientation];
    for (NSArray<NSNumber *> *a in paths) {
      id<PPath> p = [(id<PPath>)[Q alloc] initForTouchAtPoint:CGPointMake(a[1].doubleValue, a[2].doubleValue) offset:a[0].doubleValue];
      for (NSUInteger i = 3; i + 2 < a.count; i += 3) [p moveToPoint:CGPointMake(a[i + 1].doubleValue, a[i + 2].doubleValue) atOffset:a[i].doubleValue];
      [p liftUpAtOffset:a.lastObject.doubleValue]; [rec addPointerEventPath:p];
    }
    NSError *e = nil; return [rec synthesizeWithError:&e] ? nil : (e.localizedDescription ?: @"failed");
  } @catch (NSException *x) { return x.reason ?: x.name; }
}
