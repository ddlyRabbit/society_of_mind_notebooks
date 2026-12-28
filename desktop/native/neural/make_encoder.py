#!/usr/bin/env python3
"""Writes encoder.mlmodel and encoder.map: whisper large-v3-turbo's encoder as a Core ML
program without its weights, for the Neural Engine of a Mac.

The app has the weights already, in the model that it downloads for transcription. On the
person's own Mac neural-weights.cpp copies them from that file to the places that encoder.map
names, and Core ML compiles the result. So nothing more is downloaded, and no second copy of
the model is published anywhere.

  pip install coremltools==9.0 numpy    (Linux or Mac)
  python3 make_encoder.py               writes the two files
  python3 make_encoder.py --check DIR   also writes DIR/random.ggml and DIR/weight.bin, which
                                        write_neural_weights must turn one into the other

The layout is the one Apple recommends for its Neural Engine: channels first, and every matrix
as a convolution of size one."""
import argparse, json, struct, sys, tempfile
from pathlib import Path
import numpy as np
import coremltools as ct
from coremltools.converters.mil import Builder as mb
from coremltools.converters.mil.mil import types

HERE=Path(__file__).resolve().parent
MELS,FRAMES,CTX,STATE,HEADS,LAYERS=128,3000,1500,1280,20,32

class Weights:
    """Random numbers under the names of the ggml file, in its order of dimensions."""
    def __init__(self):self.made={};self.rng=np.random.default_rng(1)
    def __call__(self,name,*shape):
        self.made[name]=self.rng.standard_normal(shape,dtype=np.float32)*0.05;return self.made[name]

def build(w):
    @mb.program(input_specs=[mb.TensorSpec(shape=(1,MELS,FRAMES),dtype=types.fp32)],opset_version=ct.target.iOS16)
    def encoder(logmel_data):
        const=lambda name,v:mb.const(val=v,name=name.replace('.','_'))
        linear=lambda x,p,bias=True:mb.conv(x=x,weight=const(p+'.weight',w(p+'.weight',STATE if not p.endswith('mlp.0') else 4*STATE,STATE if not p.endswith('mlp.2') else 4*STATE)[:,:,None,None]),pad_type='valid',**({'bias':const(p+'.bias',w(p+'.bias',STATE if not p.endswith('mlp.0') else 4*STATE))} if bias else {}))
        norm=lambda x,p:mb.layer_norm(x=x,axes=[1],epsilon=1e-5,gamma=const(p+'.weight',w(p+'.weight',STATE)),beta=const(p+'.bias',w(p+'.bias',STATE)))
        x=mb.expand_dims(x=logmel_data,axes=[2])
        for i,(inputs,stride) in enumerate(((MELS,1),(STATE,2)),1):
            p=f'encoder.conv{i}'
            x=mb.gelu(x=mb.conv(x=x,weight=const(p+'.weight',w(p+'.weight',STATE,inputs,3)[:,:,None,:]),bias=const(p+'.bias',w(p+'.bias',STATE)),strides=[1,stride],pad_type='custom',pad=[0,0,1,1]),mode='EXACT')
        x=mb.add(x=x,y=const('encoder.positional_embedding',np.ascontiguousarray(w('encoder.positional_embedding',CTX,STATE).T[None,:,None,:])))
        for n in range(LAYERS):
            p=f'encoder.blocks.{n}.'
            y=norm(x,p+'attn_ln');size=[1,HEADS,STATE//HEADS,CTX]
            q=mb.reshape(x=linear(y,p+'attn.query'),shape=size);k=mb.reshape(x=linear(y,p+'attn.key',False),shape=size);v=mb.reshape(x=linear(y,p+'attn.value'),shape=size)
            # Scaled before the product, which would not fit half precision everywhere.
            a=mb.softmax(x=mb.matmul(x=mb.mul(x=q,y=np.float32((STATE//HEADS)**-.5)),y=k,transpose_x=True),axis=-1)
            y=mb.reshape(x=mb.matmul(x=v,y=a,transpose_y=True),shape=[1,STATE,1,CTX])
            x=mb.add(x=x,y=linear(y,p+'attn.out'))
            x=mb.add(x=x,y=linear(mb.gelu(x=linear(norm(x,p+'mlp_ln'),p+'mlp.0'),mode='EXACT'),p+'mlp.2'))
        x=norm(x,'encoder.ln_post')
        return mb.transpose(x=mb.squeeze(x=x,axes=[2]),perm=[0,2,1],name='output')
    return encoder

def main():
    a=argparse.ArgumentParser();a.add_argument('--check');a=a.parse_args()
    w=Weights();model=ct.convert(build(w),convert_to='mlprogram',minimum_deployment_target=ct.target.macOS13,compute_precision=ct.precision.FLOAT16,skip_model_load=True)
    with tempfile.TemporaryDirectory() as d:
        model.save(d+'/m.mlpackage');data=Path(d)/'m.mlpackage/Data/com.apple.CoreML';spec=(data/'model.mlmodel').read_bytes();blob=(data/'weights/weight.bin').read_bytes()
    # Every weight is found again by its numbers, so the map cannot name the wrong one.
    count,version=struct.unpack_from('<II',blob);assert version==2
    halves={w.made[n].astype(np.float16).tobytes():(n,0) for n in w.made};pe=w.made['encoder.positional_embedding'].astype(np.float16)
    halves[np.ascontiguousarray(pe.T).tobytes()]=('encoder.positional_embedding',1);rows=[];at=64
    for _ in range(count):
        sentinel,kind,size,offset=struct.unpack_from('<IIQQ',blob,at);assert sentinel==0xDEADBEEF and kind==1
        name,turned=halves.pop(blob[offset:offset+size]);rows.append((offset,size//2,turned,name));at=(offset+size+63)//64*64
    assert at>=len(blob)>at-64 and len(rows)==len(w.made)
    (HERE/'encoder.mlmodel').write_bytes(spec);(HERE/'encoder.map').write_text(f'{len(blob)}\n'+''.join(f'{o} {n} {t} {name}\n' for o,n,t,name in rows))
    print(len(rows),'weights,',len(blob),'bytes; the program has',len(spec))
    if a.check:
        out=Path(a.check);out.mkdir(parents=True,exist_ok=True);(out/'weight.bin').write_bytes(blob)
        with (out/'random.ggml').open('wb') as f:
            f.write(struct.pack('<12i',0x67676d6c,51866,CTX,STATE,HEADS,LAYERS,448,STATE,HEADS,4,MELS,1));f.write(struct.pack('<2i',MELS,2)+bytes(MELS*2*4));f.write(struct.pack('<i',1)+struct.pack('<i',1)+b'a')
            for name,v in w.made.items():
                v=v.reshape(-1,*(1,)*(v.ndim<2)) if name.startswith('encoder.conv') and name.endswith('.bias') else v;half=v.ndim>1 and 'positional' not in name and not name.endswith('.bias')
                f.write(struct.pack('<3i',v.ndim,len(name),int(half))+struct.pack(f'<{v.ndim}i',*v.shape[::-1])+name.encode());f.write(v.astype(np.float16 if half else np.float32).tobytes())
if __name__=='__main__':main()
