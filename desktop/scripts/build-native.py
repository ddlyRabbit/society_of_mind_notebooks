#!/usr/bin/env python3
"""Build exact licensed public native engines separately; no model weights.

On Linux both engines are also built for graphics chips (Vulkan). That needs
glslc, the SPIR-V headers and the Vulkan headers: glslc spirv-headers
libvulkan-dev on Ubuntu. The app uses them where they work, else the CPU.
On a Mac with Apple silicon each engine is one file, which runs on the processor
or, when asked, on the graphics chip (Metal). There the speech engine can also run
its largest part on the Neural Engine, see native/neural."""
import argparse, hashlib, json, os, platform, shutil, subprocess, tarfile, tempfile, urllib.request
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
 shutil.copyfile(dest/'LICENSE',OUT/(name+'-LICENSE.txt'))
 return dest
def binary(build,name):
 candidates=[build/(name+('.exe' if os.name=='nt' else '')),build/'Release'/(name+('.exe' if os.name=='nt' else ''))]
 found=[x for x in candidates if x.is_file()]
 if len(found)!=1:raise RuntimeError('Missing native output '+name)
 return found[0]
def main():
 p=argparse.ArgumentParser();p.add_argument('--private-tester',action='store_true');p.add_argument('--jobs',type=int,default=4);p.add_argument('--only',help='one build, such as speech-vulkan');args=p.parse_args()
 mac=platform.system()=='Darwin' and platform.machine()=='arm64'
 if not mac and (platform.machine().lower() not in ('x86_64','amd64') or platform.system() not in ('Windows','Linux')):raise RuntimeError('Only x64 Windows/Linux and Apple silicon are supported')
 BUILD.mkdir(exist_ok=True);OUT.mkdir(exist_ok=True)
 for engine in SOURCES:
  if args.only and not args.only.startswith(engine+'-'):continue
  src=source(engine)
  if mac and engine=='speech':
   # The encoder may run on the Neural Engine, from a Core ML model that the worker names.
   shutil.copyfile(NATIVE/'neural'/'whisper-encoder.mm',src/'src'/'coreml'/'whisper-encoder.mm');(OUT/'neural').mkdir(exist_ok=True)
   for part in ('encoder.mlmodel','encoder.map'):shutil.copyfile(NATIVE/'neural'/part,OUT/'neural'/part)
  for variant in ('metal',) if mac else ('portable','avx2',*(('vulkan',) if platform.system()=='Linux' else ())):
   if args.only and args.only!=engine+'-'+variant:continue
   build=BUILD/(engine+'-'+variant)
   flags=['-DSOM_DESKTOP_OPTIMIZED='+('OFF' if variant in ('portable','metal') else 'ON'),'-DSOM_DESKTOP_VULKAN='+('ON' if variant=='vulkan' else 'OFF')]
   if variant in ('avx2','vulkan'):flags+=['-DGGML_AVX=ON','-DGGML_AVX2=ON','-DGGML_FMA=ON','-DGGML_F16C=ON','-DGGML_BMI2=ON','-DGGML_AVX512=OFF','-DGGML_AVX_VNNI=OFF']
   run(['cmake','-S',NATIVE,'-B',build,'-DCMAKE_BUILD_TYPE=Release','-DSOM_ENGINE='+engine,'-D'+('WHISPER_SOURCE' if engine=='speech' else 'LLAMA_SOURCE')+'='+str(src),*flags])
   target='som-desktop-'+engine
   run(['cmake','--build',build,'--config','Release','--parallel',str(max(1,min(8,args.jobs))),'--target',target,'som-cpu-probe'])
   ext='.exe' if os.name=='nt' else ''
   shutil.copy2(binary(build,target),OUT/(target+'-'+variant+ext))
   if engine=='speech' and variant in ('portable','metal'):shutil.copy2(binary(build,'som-cpu-probe'),OUT/('som-cpu-probe'+ext))
   print(engine,variant,sha(OUT/(target+'-'+variant+ext)),flush=True)
 if args.only:return
 # Does not assert the actual model runtime. Explicit tester may offer the
 # combined download; real receipt is required before recording/summarization.
 cfg={'platform':'win32' if os.name=='nt' else 'darwin' if mac else 'linux','nativeCPUCompiled':True,'privateTester':args.private_tester}
 (OUT/'build-admission.json').write_text(json.dumps(cfg),encoding='utf-8')
 print('CPU feature probe:',subprocess.check_output([str(OUT/('som-cpu-probe'+('.exe' if os.name=='nt' else '')))],text=True).strip(),flush=True)
if __name__=='__main__':main()
