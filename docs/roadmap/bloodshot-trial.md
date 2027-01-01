# Bloodshot modelling trial

**Stopped at the toolchain check.** The command-line program runs. This machine could not build the custom modelling code under the directory-only rule. There is no pump comparison or recommendation about surface quality.

## What ran

I used the tagged [Linux x64 release 0.1.2](https://github.com/anomalyco/bloodshot/releases/tag/v0.1.2) on Ubuntu 26.04.1. I checked the release digests and the Linux signature with the public key and message format in the tagged installer. I extracted the archive directly. The installer never ran.

The downloaded binary needed GLU, OpenGL and libexif. I verified and unpacked the three Ubuntu runtime packages into the trial directory. I ran the CLI with that directory writable, system libraries read-only, an empty environment apart from local paths, no network and no access to the repository or user home. The version command printed `bloodshot 0.1.2`. Both the main and project help commands ran.

## Where the trial stopped

The [standalone CLI](https://github.com/anomalyco/bloodshot/blob/v0.1.2/README.md) provides viewing, project and media commands. It has no command to compile a custom lathe, sweep and union into a GLB. That path uses the source toolchain.

The [Linux build requirements](https://github.com/anomalyco/bloodshot/blob/v0.1.2/docs/setup.md#linux-headless) include Clang with C23 embed support, glslc, wgpu-native and development headers. Clang and glslc were absent. The standard include locations lacked Wayland, XCB, xkbcommon, FFmpeg and WebGPU headers. The launcher specifically checks for the display headers even on headless builds.

I stopped before system installation or changes to the launcher. No toolchain, dependency, sample or Blood source entered Fresnel. No credentials or project files went to the tool.

## What remains unmeasured

A comparison still needs the same drawing for both pumps, the same materials and cameras, a 6,000-triangle near limit, matching coarse levels and a close view of the spout joint. The version command provides no evidence about shape, shading, UVs, file size or time to model.
