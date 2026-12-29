#!/usr/bin/env python3
"""Build exact licensed public native engines separately; no model weights.

On Linux and Windows each engine is built for the processors of today as well, see X64, and for graphics
chips (Vulkan). That needs glslc, the SPIR-V headers and the Vulkan headers: glslc spirv-headers libvulkan-dev
on Ubuntu. GLSLC names another shader compiler and VULKAN_HEADERS its headers: the one of Ubuntu 24.04 leaves
out much, so the released app is built with that of 26.04, see ubuntu-app.yml. The app asks each engine for the
chips it sees, tries every one after the download, and keeps the quickest that heard the same words.
On a Mac with Apple silicon each engine is one file, which runs on the processor
or, when asked, on the graphics chip (Metal). There the speech engine can also run
its largest part on the Neural Engine, see native/neural.

On Windows clang builds them, for Intel and AMD (x64) and with --arch arm64 for Snapdragon PCs.
It needs Visual Studio's libraries, LLVM, CMake and Ninja, and for the graphics chips:
  x64    glslc in PATH or GLSLC, and vcpkg install vulkan-headers vulkan-loader spirv-headers
  arm64  vcpkg install opencl:arm64-windows-static (Qualcomm's own way to its Adreno chips)
The result is in native-win/x64 and native-win/arm64."""
import argparse, hashlib, json, os, platform, shutil, subprocess, sys, tarfile, urllib.request, zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
NATIVE=ROOT/'native'; BUILD=ROOT/'native-build'; OUT=ROOT/'native-bin'
SOURCES={
 'speech':('whisper.cpp','96ec4d9823e9d0211944172da35f9f29134af990','4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7'),
 'text':('llama.cpp','7fe450e19305b828c199d602c23a8337aaa1f03b','a6861d549427f814dc591c439e08206f67ffaba0248344d421589abf18199e67'),
}
def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def run(args):subprocess.run([str(x) for x in args],check=True)
def visual_studio(arch):
 """What Visual Studio's own prompt sets, so that clang finds Windows' libraries and tools for that chip."""
 where=Path(os.environ['ProgramFiles(x86)'])/'Microsoft Visual Studio/Installer/vswhere.exe'
 root=subprocess.check_output([str(where),'-latest','-products','*','-property','installationPath'],text=True).strip()
 host='arm64' if platform.machine().lower()=='arm64' else 'amd64';want='amd64' if arch=='x64' else 'arm64'
 out=subprocess.check_output(f'"{root}\\VC\\Auxiliary\\Build\\vcvarsall.bat" {host if host==want else host+"_"+want} >nul && set',shell=True,text=True)
 os.environ.update(dict(line.split('=',1) for line in out.splitlines() if '=' in line))
 # Its own clang fits its libraries; another one may be too old for them.
 clang=Path(root)/'VC/Tools/Llvm'/('ARM64' if host=='arm64' else 'x64')/'bin'
 if (clang/'clang.exe').is_file():os.environ['PATH']=str(clang)+os.pathsep+os.environ['PATH']
 print(subprocess.check_output(['clang','--version'],text=True).splitlines()[0],flush=True)
# On Windows: the engines for each chip, and what each may expect of it.
# Beyond AVX2, and what ggml calls it: Intel from Alder Lake, Intel from Ice Lake and AMD from Zen 4. The graphics engines
# leave little to the processor and keep to AVX2.
X64={'avx2':(),'avxvnni':('AVX_VNNI',),'avx512':('AVX512','AVX512_VBMI','AVX512_VNNI'),'vulkan':()}
WINDOWS={'x64':('portable',*X64),'arm64':('portable','dotprod','i8mm','opencl')}
ARM={'portable':'armv8-a','dotprod':'armv8.2-a+dotprod+fp16','i8mm':'armv8.2-a+dotprod+fp16+i8mm','opencl':'armv8.2-a+dotprod+fp16'}
def windows_flags(arch,variant):
 triple={'x64':'x86_64','arm64':'aarch64'}[arch]+'-pc-windows-msvc';vcpkg=Path(os.environ.get('VCPKG_INSTALLATION_ROOT','C:/vcpkg'))/'installed'
 flags=['-G','Ninja','-DCMAKE_C_COMPILER=clang','-DCMAKE_CXX_COMPILER=clang++','-DCMAKE_C_FLAGS=-Wno-incompatible-pointer-types','-DCMAKE_C_COMPILER_TARGET='+triple,'-DCMAKE_CXX_COMPILER_TARGET='+triple]
 if arch=='arm64':flags+=['-DCMAKE_SYSTEM_NAME=Windows','-DCMAKE_SYSTEM_PROCESSOR=arm64','-DSOM_ARM_ARCH='+ARM[variant]]
 if variant=='vulkan':
  x=vcpkg/'x64-windows';glslc=os.environ.get('GLSLC') or shutil.which('glslc')
  if not glslc:raise RuntimeError('glslc is needed for the graphics engine')
  flags+=['-DVulkan_INCLUDE_DIR='+(x/'include').as_posix(),'-DVulkan_LIBRARY='+(x/'lib/vulkan-1.lib').as_posix(),'-DVulkan_GLSLC_EXECUTABLE='+Path(glslc).as_posix(),'-DCMAKE_PREFIX_PATH='+x.as_posix()]
 if variant=='opencl':
  x=vcpkg/'arm64-windows-static';flags+=['-DOpenCL_INCLUDE_DIR='+(x/'include').as_posix(),'-DOpenCL_LIBRARY='+(x/'lib/OpenCL.lib').as_posix(),'-DSOM_DESKTOP_OPENCL=ON']
 return flags
def shaders():
 """On Linux: another shader compiler and its headers than the system's, from GLSLC and VULKAN_HEADERS. Ubuntu 24.04's own knows
 neither whole-number dot products, which chips from Intel and AMD need to be quick, nor NVIDIA's newer way with matrices."""
 glslc,headers=os.environ.get('GLSLC'),os.environ.get('VULKAN_HEADERS')
 return [*(['-DVulkan_GLSLC_EXECUTABLE='+glslc] if glslc else []),*(['-DVulkan_INCLUDE_DIR='+headers] if headers else [])]
def source(engine):
 name,rev,digest=SOURCES[engine];archive=BUILD/(name+'-'+rev+'.tar.gz');dest=BUILD/(name+'-'+rev)
 if not archive.exists():
  temp=archive.with_suffix('.partial')
  try:
   with urllib.request.urlopen(f'https://codeload.github.com/ggml-org/{name}/tar.gz/{rev}',timeout=120) as r,temp.open('wb') as f:shutil.copyfileobj(r,f,1024*1024)
   if sha(temp)!=digest:raise RuntimeError('Source archive digest mismatch')
   temp.replace(archive)
  finally:temp.unlink(missing_ok=True)
 if sha(archive)!=digest:raise RuntimeError('Pinned public source digest mismatch')
 if dest.exists():shutil.rmtree(dest)
 with tarfile.open(archive,'r:gz') as t:t.extractall(BUILD,filter='data')
 assert (dest/'LICENSE').is_file()
 if engine=='speech':run([sys.executable,ROOT.parent/'scripts/whisper-one-listen.py',dest])
 shutil.copyfile(dest/'LICENSE',OUT/(name+'-LICENSE.txt'))
 return dest
# For the NPU of a Windows PC, see native/npu. ONNX Runtime is Microsoft's, under the MIT license.
# Windows ML, which finds the NPU maker's part, has Microsoft's own terms for whoever ships it.
PACKAGES={
 'microsoft.ml.onnxruntime':('1.30.0','30df119bd9164eaa187666d93147448fdd4a9a1a3caf83f1505daf7af2d1c5d2'),
 'microsoft.windows.ai.machinelearning':('2.6.93','219bd7862a617f63f95e598c1c7e3b7c21c1e0fa28bf54ff9e6484d72ff6eba6'),
}
def package(name):
 version,digest=PACKAGES[name];file=BUILD/f'{name}.{version}.zip'
 if not file.exists():
  with urllib.request.urlopen(f'https://api.nuget.org/v3-flatcontainer/{name}/{version}/{name}.{version}.nupkg',timeout=120) as r:file.write_bytes(r.read())
 if sha(file)!=digest:raise RuntimeError('Pinned package digest mismatch')
 return zipfile.ZipFile(file)
def npu_parts(arch,windows_ml):
 parts=OUT/'neural';parts.mkdir(exist_ok=True)
 for f in ('encoder-16.onnx','encoder-32.onnx','encoder.map'):shutil.copyfile(NATIVE/'npu'/f,parts/f)
 z=package('microsoft.ml.onnxruntime');headers=BUILD/'onnxruntime';headers.mkdir(exist_ok=True)
 for n in z.namelist():
  if n.startswith('build/native/include/') and not n.endswith('/'):(headers/Path(n).name).write_bytes(z.read(n))
 (parts/'onnxruntime.dll').write_bytes(z.read(f'runtimes/win-{arch}/native/onnxruntime.dll'));(parts/'onnxruntime-LICENSE.txt').write_bytes(z.read('LICENSE'));(parts/'onnxruntime-notices.txt').write_bytes(z.read('ThirdPartyNotices.txt'))
 if windows_ml:
  z=package('microsoft.windows.ai.machinelearning');dll='Microsoft.Windows.AI.MachineLearning.dll'
  (parts/dll).write_bytes(z.read(f'runtimes/win-{arch}/native/{dll}'));(parts/'windows-ml-LICENSE.txt').write_bytes(z.read('license.txt'));(parts/'windows-ml-notices.txt').write_bytes(z.read('ThirdPartyNotices.txt'))
 return headers
def binary(build,name):
 candidates=[build/(name+('.exe' if os.name=='nt' else '')),build/'Release'/(name+('.exe' if os.name=='nt' else ''))]
 found=[x for x in candidates if x.is_file()]
 if len(found)!=1:raise RuntimeError('Missing native output '+name)
 return found[0]
def main():
 p=argparse.ArgumentParser();p.add_argument('--private-tester',action='store_true');p.add_argument('--jobs',type=int,default=4);p.add_argument('--only',help='one engine, such as speech, or one build, such as speech-vulkan');p.add_argument('--arch',choices=('x64','arm64'),help='on Windows, the chip to build for');p.add_argument('--windows-ml',action='store_true',help='on Windows, put Windows ML in, after its license was accepted');args=p.parse_args()
 mac=platform.system()=='Darwin' and platform.machine()=='arm64'
 windows=platform.system()=='Windows'
 if not mac and not windows and (platform.machine().lower()!='x86_64' or platform.system()!='Linux'):raise RuntimeError('Only Windows, x64 Linux and Apple silicon are supported')
 global OUT,BUILD
 arch=args.arch or ('arm64' if platform.machine().lower()=='arm64' else 'x64')
 if windows:OUT=ROOT/'native-win'/arch;BUILD=BUILD/arch;OUT.parent.mkdir(exist_ok=True);BUILD.parent.mkdir(exist_ok=True);visual_studio(arch)
 BUILD.mkdir(exist_ok=True);OUT.mkdir(exist_ok=True)
 for engine in SOURCES:
  if args.only and args.only.split('-')[0]!=engine:continue
  src=source(engine)
  if mac and engine=='speech':
   # The encoder may run on the Neural Engine, from a Core ML model that the worker names.
   shutil.copyfile(NATIVE/'neural'/'whisper-encoder.mm',src/'src'/'coreml'/'whisper-encoder.mm');(OUT/'neural').mkdir(exist_ok=True)
   for part in ('encoder.mlmodel','encoder.map'):shutil.copyfile(NATIVE/'neural'/part,OUT/'neural'/part)
  if windows and engine=='speech':headers=npu_parts(arch,args.windows_ml)
  for variant in WINDOWS[arch] if windows else ('metal',) if mac else ('portable',*X64):
   if args.only not in (None,engine,engine+'-'+variant):continue
   build=BUILD/(engine+'-'+variant)
   flags=['-DSOM_DESKTOP_OPTIMIZED='+('ON' if variant in X64 else 'OFF'),'-DSOM_DESKTOP_VULKAN='+('ON' if variant=='vulkan' else 'OFF')]
   if variant in X64:flags+=[f'-DGGML_{x}=ON' for x in ('AVX','AVX2','FMA','F16C','BMI2')]+[f'-DGGML_{x}='+('ON' if x in X64[variant] else 'OFF') for x in ('AVX_VNNI','AVX512','AVX512_VBMI','AVX512_VNNI','AVX512_BF16')]
   if variant=='vulkan' and not windows:flags+=shaders()
   if windows:flags+=windows_flags(arch,variant)+(['-DORT_INCLUDE='+headers.as_posix()] if engine=='speech' else [])
   run(['cmake','-S',NATIVE,'-B',build,'-DCMAKE_BUILD_TYPE=Release','-DSOM_ENGINE='+engine,'-D'+('WHISPER_SOURCE' if engine=='speech' else 'LLAMA_SOURCE')+'='+str(src),*flags])
   target='som-desktop-'+engine
   run(['cmake','--build',build,'--config','Release','--parallel',str(max(1,min(8,args.jobs))),'--target',target,'som-cpu-probe'])
   ext='.exe' if os.name=='nt' else ''
   shutil.copy2(binary(build,target),OUT/(target+'-'+variant+ext))
   if engine=='speech' and variant in ('portable','metal'):shutil.copy2(binary(build,'som-cpu-probe'),OUT/('som-cpu-probe'+ext))
   print(engine,variant,sha(OUT/(target+'-'+variant+ext)),flush=True)
 if args.only and '-' in args.only:return
 # Does not assert the actual model runtime. Explicit tester may offer the
 # combined download; real receipt is required before recording/summarization.
 cfg={'platform':'win32' if os.name=='nt' else 'darwin' if mac else 'linux','nativeCPUCompiled':True,'privateTester':args.private_tester}
 (OUT/'build-admission.json').write_text(json.dumps(cfg),encoding='utf-8')
 if args.only=='text' or windows and arch!=('arm64' if platform.machine().lower()=='arm64' else 'x64'):return # No probe, or built for another chip than this one.
 print('CPU feature probe:',subprocess.check_output([str(OUT/('som-cpu-probe'+('.exe' if os.name=='nt' else '')))],text=True).strip(),flush=True)
if __name__=='__main__':main()
