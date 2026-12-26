/*!
 * Derived from EZ-Tree 1.1.0 (dcf309b), https://github.com/dgreenheck/ez-tree
 *
 * MIT License
 *
 * Copyright (c) 2024 Daniel Greenheck
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// Indexed by branching order. The files contain no external material or image references.
export const forms = {
  ash_large: {"seed":29919,"levels":3,"evergreen":false,"force":0.01,"angle":[0,39,39,51],"children":[10,4,3],"length":[45,29.42,15.3,4.6],"radius":[3.03,0.53,0.79,1.11],"sections":[12,8,6,4],"segments":[8,6,4,3],"start":[0,0.32,0.34,0],"taper":[0.7,0.6199999999999999,0.7599999999999999,0],"twist":[0.09,-0.07,0,0],"gnarliness":[-0.05,0.2,0.16,0.049999999999999996],"leaves":{"angle":30,"count":10,"size":4.62,"start":0.01,"sizeVariance":0.72}},
  ash_medium: {"seed":36330,"levels":3,"evergreen":false,"force":0.01,"angle":[0,48,75,60],"children":[7,4,3],"length":[43.47,27.14,9.51,4.6],"radius":[2,0.63,0.76,0.7],"sections":[12,8,6,4],"segments":[12,6,4,3],"start":[0,0.23,0.33,0],"taper":[0.7,0.7,0.7,0.7],"twist":[0.09,-0.07,0,0],"gnarliness":[0.03,0.25,0.2,0.09],"leaves":{"angle":55,"count":16,"size":2.67,"start":0,"sizeVariance":0.72}},
  ash_small: {"seed":26867,"levels":2,"evergreen":false,"force":0.01,"angle":[0,48,75,60],"children":[10,3,3],"length":[23.87,18,5.59,4.6],"radius":[0.81,0.56,0.76,0.7],"sections":[12,10,10,10],"segments":[8,6,4,3],"start":[0,0.53,0.33,0],"taper":[0.7,0.7,0.7,0.7],"twist":[0.3,-0.07,0,0],"gnarliness":[0.11,0.09,0.05,0.09],"leaves":{"angle":55,"count":30,"size":2.05,"start":0,"sizeVariance":0.717}},
  aspen_large: {"seed":30631,"levels":2,"evergreen":false,"force":0.021739130434782622,"angle":[0,47,63,7],"children":[10,6,0],"length":[69.60000000000001,18.56,11.19,1],"radius":[1.11,0.5800000000000001,0.7,0.7],"sections":[12,10,8,6],"segments":[8,6,4,3],"start":[0,0.62,0.049999999999999975,0],"taper":[0.7000000000000001,0.13,0.7,0.7],"twist":[0,0,0,0],"gnarliness":[0.05,-0.030000000000000006,0.12,0.02],"leaves":{"angle":36,"count":20,"size":3.4782608695652173,"start":0.15217391304347827,"sizeVariance":0.7}},
  aspen_medium: {"seed":18020,"levels":2,"evergreen":false,"force":0.0148,"angle":[0,75,32,7],"children":[10,3,3],"length":[50,6.07,11.19,1],"radius":[0.72,0.41,0.7,0.7],"sections":[12,10,8,6],"segments":[8,6,4,3],"start":[0,0.59,0.35,0],"taper":[0.37,0.13,0.7,0.7],"twist":[0,0,0,0],"gnarliness":[0.05,0.12,0.12,0.02],"leaves":{"angle":30,"count":11,"size":2.5,"start":0.124,"sizeVariance":0.7}},
  aspen_small: {"seed":36330,"levels":2,"evergreen":false,"force":0.010869565217391311,"angle":[0,70,35,7],"children":[4,3,3],"length":[23.99,3.36,7.699999999999999,1],"radius":[0.36999999999999994,0.41,0.7,0.7],"sections":[12,10,8,6],"segments":[8,6,4,3],"start":[0,0.44999999999999996,0.32999999999999996,0],"taper":[0.37,0.13,0.7,0.7],"twist":[0,0,0,0],"gnarliness":[0.04,-0.010000000000000007,0.12,0.02],"leaves":{"angle":30,"count":13,"size":2.5,"start":0.2,"sizeVariance":0.7}},
  bush_1: {"seed":45590,"levels":3,"evergreen":false,"force":0.0,"angle":[0,21.521739130434785,62.608695652173914,60],"children":[7,3,2],"length":[0.1,15.302173913043479,5.59,4.6],"radius":[0.5793478260869566,0.9521739130434783,0.76,0.7],"sections":[6,6,10,10],"segments":[4,4,4,3],"start":[0,0.53,0.33,0],"taper":[0.7,0.7,0.7,0.7],"twist":[0.3,-0.07,0,0],"gnarliness":[0.11,0.09,0.05,0.09],"leaves":{"angle":55,"count":12,"size":2.4456521739130435,"start":0,"sizeVariance":0.717}},
  bush_2: {"seed":45590,"levels":2,"evergreen":false,"force":0,"angle":[0,19.565217391304348,27.39130434782609,60],"children":[10,3,2],"length":[0.1,19.645652173913046,7.701086956521739,4.6],"radius":[0.5793478260869566,0.9521739130434783,0.76,0.7],"sections":[3,4,10,10],"segments":[4,4,4,3],"start":[0,0.6413043478260869,0.7065217391304348,0],"taper":[0.7,0.7,0.7,0.7],"twist":[0.3586956521739131,-0.043478260869565244,0,0],"gnarliness":[0.021739130434782594,0.10869565217391308,0.05,0.09],"leaves":{"angle":55,"count":7,"size":2.4456521739130435,"start":0,"sizeVariance":0.717}},
  bush_3: {"seed":31343,"levels":3,"evergreen":true,"force":0,"angle":[0,66.52173913043478,52.82608695652174,0],"children":[13,4,4],"length":[10.958695652173914,21.81739130434783,13.130434782608695,5.529347826086957],"radius":[0.5793478260869566,0.9521739130434783,0.6858695652173914,0.7391304347826086],"sections":[4,3,3,10],"segments":[3,3,3,3],"start":[0,0.14130434782608695,0.29347826086956524,0],"taper":[0.7,0.7,0.7,0.7],"twist":[0.3,-0.03260869565217389,0,0],"gnarliness":[0.05434782608695654,0.06521739130434778,0.05,0.09],"leaves":{"angle":54,"count":3,"size":3.0434782608695654,"start":0.15217391304347827,"sizeVariance":0.45652173913043476}},
  oak_large: {"seed":23399,"levels":3,"evergreen":false,"force":0.02,"angle":[0,54,43,32],"children":[9,5,3],"length":[47.7,29.39,17.62,7.16],"radius":[3,0.69,0.69,1.19],"sections":[16,9,8,3],"segments":[12,5,3,3],"start":[0,0.35,0.1,0.0],"taper":[0.73,0.42,0.69,0.75],"twist":[-0.23,0.42,0,0],"gnarliness":[-0.04,0.16,-0.06,0.09],"leaves":{"angle":36,"count":10,"size":4.5,"start":0.16,"sizeVariance":0.7}},
  oak_medium: {"seed":35729,"levels":3,"evergreen":false,"force":0.02,"angle":[0,54,58,32],"children":[6,4,3],"length":[37.24,11.08,12.39,7.16],"radius":[1.41,0.9,0.69,1.19],"sections":[8,6,3,1],"segments":[7,5,3,3],"start":[0,0.49,0.06,0.12],"taper":[0.73,0.42,0.69,0.75],"twist":[-0.23,0.42,0,0],"gnarliness":[0,-0.1,-0.15,0.09],"leaves":{"angle":42,"count":18,"size":2.5,"start":0.16,"sizeVariance":0.7}},
  oak_small: {"seed":30895,"levels":3,"evergreen":false,"force":0.01,"angle":[0,54,58,32],"children":[4,2,3],"length":[28.08,4.55,9.78,7.16],"radius":[1,1.02,0.69,1.19],"sections":[16,9,8,1],"segments":[7,5,3,3],"start":[0,0.49,0.06,0.12],"taper":[0.73,0.42,0.69,0.75],"twist":[-0.23,0.42,0,0],"gnarliness":[0.07,-0.08,0.11,0.09],"leaves":{"angle":42,"count":14,"size":1.38,"start":0.16,"sizeVariance":0.7}},
  pine_large: {"seed":44166,"levels":1,"evergreen":true,"force":0.009000000000000001,"angle":[0,129.1304347826087,16,60],"children":[100,3,0],"length":[65.25217391304348,34.84782608695652,27.246739130434783,1],"radius":[1.271739130434783,0.366304347826087,0.7,0.7],"sections":[12,10,8,6],"segments":[8,6,4,3],"start":[0,0.29347826086956524,0.14,0.3],"taper":[0.7,0.7,0.7,0.7],"twist":[0,0,0,0],"gnarliness":[0.05,0.08,0,0],"leaves":{"angle":17,"count":18,"size":2.608695652173913,"start":0.07608695652173914,"sizeVariance":0.201}},
  pine_medium: {"seed":13977,"levels":1,"evergreen":true,"force":-0.003,"angle":[0,110,16,60],"children":[82,3,5],"length":[50,23.87,14.08,1],"radius":[1.05,0.36,0.7,0.7],"sections":[12,10,8,6],"segments":[8,6,4,3],"start":[0,0.27,0.14,0.3],"taper":[0.7,0.7,0.7,0.7],"twist":[0,0,0,0],"gnarliness":[0.05,0.08,0,0],"leaves":{"angle":39,"count":30,"size":1.435,"start":0.09,"sizeVariance":0.201}},
  pine_small: {"seed":11744,"levels":1,"evergreen":true,"force":0,"angle":[0,117,60,60],"children":[91,7,5],"length":[39.55,12.12,10,1],"radius":[0.55,0.41,0.7,0.7],"sections":[12,10,8,6],"segments":[8,6,4,3],"start":[0,0.16,0.3,0.3],"taper":[0.7,0.7,0.7,0.7],"twist":[0,0,0,0],"gnarliness":[0.05,0.08,0,0],"leaves":{"angle":10,"count":21,"size":0.965,"start":0,"sizeVariance":0.7}},
  trellis: {"seed":41563,"levels":3,"evergreen":false,"force":0.026,"angle":[0,26,79,0],"children":[7,5,1],"length":[4.8,16.9,11.3,11.1],"radius":[0.27,0.71,0.84,0.48],"sections":[6,12,10,4],"segments":[3,3,3,3],"start":[0,0.19,0.1,0.06],"taper":[0.6,0.5,0.5,0.5],"twist":[-0.02,-0.01,0.09,0],"gnarliness":[0,0.02,-0.41,0.09],"leaves":{"angle":30,"count":13,"size":1.7,"start":0,"sizeVariance":0.5}},
} as const;
