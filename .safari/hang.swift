// Hangs the GPU from another program for a moment, so the system throws away other programs' work ("innocent victim").
import Metal; import Foundation
let d = MTLCreateSystemDefaultDevice()!; let q = d.makeCommandQueue()!
let src = "#include <metal_stdlib>\nusing namespace metal; kernel void k(device atomic_uint* b [[buffer(0)]], uint i [[thread_position_in_grid]]) { uint x = i; while (atomic_load_explicit(b, memory_order_relaxed) != 12345u) { x = x * 1664525u + 1013904223u; atomic_fetch_add_explicit(b + 1, x & 1u, memory_order_relaxed); } }"
let p = try! d.makeComputePipelineState(function: d.makeLibrary(source: src, options: nil).makeFunction(name: "k")!)
let b = d.makeBuffer(length: 64)!
for n in 0..<3 { let t = Date(); let c = q.makeCommandBuffer()!; let e = c.makeComputeCommandEncoder()!; e.setComputePipelineState(p); e.setBuffer(b, offset: 0, index: 0)
  e.dispatchThreads(MTLSize(width: 1 << 16, height: 1, depth: 1), threadsPerThreadgroup: MTLSize(width: 64, height: 1, depth: 1)); e.endEncoding(); c.commit()
  let s = DispatchSemaphore(value: 0); DispatchQueue.global().async { c.waitUntilCompleted(); s.signal() }
  if s.wait(timeout: .now() + 25) == .timedOut { b.contents().assumingMemoryBound(to: UInt32.self)[0] = 12345; print("HANG \(n) no watchdog, released after 25 s"); _ = s.wait(timeout: .now() + 5); b.contents().assumingMemoryBound(to: UInt32.self)[0] = 0 }
  else { print("HANG \(n) ended after \(Date().timeIntervalSince(t)) s status \(c.status.rawValue) error \(String(describing: c.error))") } }
