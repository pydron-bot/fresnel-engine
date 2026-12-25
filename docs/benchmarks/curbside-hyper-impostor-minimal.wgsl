var<private> v: vec4<f32>;
@fragment
fn main(@builtin(position) fragCoord: vec4<f32>) -> @location(0) vec4<f32> {
  v = fragCoord;
  return vec4<f32>(v.xy.x, 0.0, 0.0, 1.0);
}
