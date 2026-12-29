#!/usr/bin/env bash
# Build the official pinned source with our existing iOS 15 floor. The upstream
# prebuilt framework requires iOS 16.4, so it must not be strongly linked here.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
package="$root/ios/App/NativeWhisper-SPM"
source_sha=4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7
build_tag="whisper.cpp-1.9.6-96ec4d9-silero6.2-ios15-macos13.3-metal-bf16off-legacy-blas-three-slices-one-listen-neural-$(cat "$root"/ios/neural/*.mm "$root"/ios/neural/*.cpp "$root"/ios/neural/*.h "$root"/scripts/whisper-one-listen.py | shasum -a 256 | cut -c1-12)"
[[ "$(uname -s)" == Darwin ]] || { echo 'Native Whisper Apple framework compilation requires macOS/Xcode.' >&2; exit 1; }
command -v cmake >/dev/null && command -v python3 >/dev/null && command -v xcodebuild >/dev/null
xcode_version="$(xcodebuild -version | tr '\n' ' ')"
identity="$build_tag $source_sha $xcode_version"
if [[ -f "$package/whisper.xcframework/Info.plist" && -f "$package/.source-receipt" ]] && [[ "$(cat "$package/.source-receipt")" == "$identity" ]];then echo 'Native Whisper framework already built for this exact source, target floor and Xcode.';exit 0;fi
work="$(mktemp -d "${TMPDIR:-/tmp}/som-whisper-source.XXXXXX")";trap 'rm -rf "$work"' EXIT
curl --fail --silent --show-error --location --retry 2 --max-time 120 'https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/96ec4d9823e9d0211944172da35f9f29134af990' -o "$work/source.tgz"
printf '%s  %s\n' "$source_sha" "$work/source.tgz" | shasum -a 256 -c -
tar -xzf "$work/source.tgz" -C "$work"
cd "$work/whisper.cpp-96ec4d9823e9d0211944172da35f9f29134af990"
# The same sound is not worked out twice, and the encoder may run on the Neural Engine, see ios/neural.
python3 "$root/scripts/whisper-one-listen.py" .
cp "$root"/ios/neural/whisper-encoder.mm "$root"/ios/neural/som-weights.cpp src/coreml/
cp "$root"/ios/neural/som-neural.h include/
# Use the pinned upstream universal-framework builder, retaining its real
# linker/architecture/header handling. Restrict to the platforms we actually
# use (iOS/macOS), set iOS 15, and fail on unguarded OS-specific API use.
python3 - <<'PY'
from pathlib import Path
p=Path('build-xcframework.sh');s=p.read_text()
for old,new in [('IOS_MIN_OS_VERSION=16.4','IOS_MIN_OS_VERSION=15.0'),('GGML_METAL_USE_BF16=ON','GGML_METAL_USE_BF16=OFF'),('COMMON_C_FLAGS="-Wno-macro-redefined','COMMON_C_FLAGS="-Werror=unguarded-availability -Wno-macro-redefined'),('COMMON_CXX_FLAGS="-Wno-macro-redefined','COMMON_CXX_FLAGS="-Werror=unguarded-availability -Wno-macro-redefined'),('    cp ggml/include/gguf.h         ${header_path}\n','    cp ggml/include/gguf.h         ${header_path}\n    cp include/som-neural.h        ${header_path}\n'),('    header "gguf.h"\n','    header "gguf.h"\n    header "som-neural.h"\n')]:
 assert s.count(old)==1,old;s=s.replace(old,new)
a=s.index('echo "Building for visionOS..."');b=s.index('# Setup frameworks and copy binaries and headers',a);s=s[:a]+s[b:]
s='\n'.join(line for line in s.splitlines() if not (('build-visionos' in line or 'build-tvos' in line) and ('setup_framework_structure ' in line or 'combine_static_libraries ' in line or '-framework $(pwd)/' in line or '-debug-symbols $(pwd)/' in line)))+'\n'
s=s.replace('/build-macos/dSYMS/','/build-macos/dSYMs/')
assert not any(('build-visionos' in line or 'build-tvos' in line) and ('-framework' in line or '-debug-symbols' in line) for line in s.splitlines())
start=s.index('    # Platform-specific post-processing for device builds');stop=s.index('    echo "Creating properly formatted dSYM..."',start);s=s[:start]+'    xcrun vtool -show-build "${base_dir}/${output_lib}"\n\n'+s[stop:]
p.write_text(s)
m=Path('src/CMakeLists.txt');t=m.read_text()
for old,new in [('        coreml/whisper-encoder.mm\n','        coreml/whisper-encoder.mm\n        coreml/som-weights.cpp\n'),('    target_include_directories(${TARGET} PUBLIC\n        .\n        )\n\n    target_link_libraries(${TARGET} PRIVATE ${FOUNDATION_FRAMEWORK}','    target_include_directories(${TARGET} PUBLIC\n        . ../include ../ggml/include\n        )\n\n    target_link_libraries(${TARGET} PRIVATE ${FOUNDATION_FRAMEWORK}')]:
 assert t.count(old)==1,old;t=t.replace(old,new)
m.write_text(t)
# The upstream Apple BLAS option opts into iOS 16.4's new Accelerate ABI.
# Preserve the legacy, already-available CBLAS ABI on the existing iOS 15
# floor rather than suppressing availability errors or disabling Metal.
# Same bounded model matrix dimensions fit the legacy 32-bit CBLAS arguments.
for name,prefix in [('ggml/src/ggml-blas/CMakeLists.txt','add_compile_definitions('),('ggml/src/ggml-cpu/CMakeLists.txt','target_compile_definitions(${GGML_CPU_NAME} PRIVATE ')]:
 f=Path(name);t=f.read_text()
 for macro in ['ACCELERATE_NEW_LAPACK','ACCELERATE_LAPACK_ILP64']:
  line=prefix+macro+')';assert t.count(line)==1,(name,macro);t='\n'.join(x for x in t.split('\n') if line not in x)
 f.write_text(t)
PY
bash -n build-xcframework.sh
bash build-xcframework.sh
# Never edit the deployment target of an already-built binary. Confirm actual
# compiled load commands and bundle metadata before making the package visible.
python3 - <<'PY'
import plistlib,pathlib,subprocess
r=pathlib.Path('build-apple/whisper.xcframework');meta=plistlib.loads((r/'Info.plist').read_bytes());libs=meta['AvailableLibraries'];assert len(libs)==3,libs
for lib in libs:
 ident=lib['LibraryIdentifier'];framework=r/ident/'whisper.framework';platform=lib['SupportedPlatform'];p=framework/'Info.plist'
 if platform=='macos': p=framework/'Versions/A/Resources/Info.plist';binary=framework/'Versions/A/whisper'
 else: binary=framework/'whisper'
 assert p.is_file() and binary.is_file();info=plistlib.loads(p.read_bytes());minimum=info.get('MinimumOSVersion') or info.get('LSMinimumSystemVersion');print(ident,platform,minimum,lib['SupportedArchitectures'])
 if platform=='ios': assert minimum=='15.0',info
 expected='15.0' if platform=='ios' else '13.3'
 cmd=subprocess.check_output(['xcrun','vtool','-show-build',str(binary)],text=True)
 print(cmd);assert f'minos {expected}' in cmd or f'minos {expected}.0' in cmd,cmd
 exports=subprocess.check_output(['nm','-gU',str(binary)],text=True)
 assert all(name in exports for name in ['_whisper_vad_init_from_file_with_params','_whisper_vad_detect_speech','_whisper_vad_probs','_whisper_full','_som_neural_use','_som_neural_failed','_som_neural_weights']),ident
PY
# Publish local generated artifact only after source/build proofs. No external
# release, no binary in Git, no model downloaded by the build command.
rm -rf "$package/.whisper-staging"
mkdir -p "$package/.whisper-staging"
ditto build-apple/whisper.xcframework "$package/.whisper-staging/whisper.xcframework"
rm -rf "$package/whisper.xcframework"
mv "$package/.whisper-staging/whisper.xcframework" "$package/whisper.xcframework"
printf '%s\n' "$identity" > "$package/.source-receipt"
rm -rf "$package/.whisper-staging"
echo 'Native Apple Whisper framework built from exact source; iOS15 retained.'
