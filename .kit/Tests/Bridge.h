#import <UIKit/UIKit.h>
// paths: each [t, x, y, t, x, y, ..., liftTime]. Returns nil or what went wrong.
NSString *Synth(NSArray<NSArray<NSNumber *> *> *paths, NSInteger orientation);
