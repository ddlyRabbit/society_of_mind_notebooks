#!/usr/bin/env python3
"""Writes speech.program and speech.map: the same encoder as desktop/native/neural/make_encoder.py, for the Neural
Engine of an iPhone or iPad. There it may not have more than about 1 GB of weights, so its large matrices are whole
numbers of 8 bits with one scale for each row: 640 MB instead of 1.3 GB. som-neural.mm fills them in on the device,
from the speech model that the app has already.

  pip install coremltools==9.0 numpy    (Linux or Mac)
  python3 make_encoder.py               writes the two files
  python3 make_encoder.py --check DIR   also writes DIR/random.ggml and DIR/weight.bin, see tests/ios-neural.sh"""
import argparse, struct, tempfile
from pathlib import Path
import numpy as np
import coremltools as ct
from coremltools.converters.mil import Builder as mb
from coremltools.converters.mil.mil import types

HERE=Path(__file__).resolve().parent
MELS,FRAMES,CTX,STATE,HEADS,LAYERS=128,3000,1500,1280,20,32
HALF,WHOLE=1,4 # How Core ML's weight file names numbers of 16 and of 8 bits.

def whole(v):
    """One scale for each row, in half precision, and the numbers in units of it. som-neural.mm does exactly this."""
    scale=(np.abs(v).max(axis=1)/np.float32(127)).astype(np.float16);scale=np.maximum(scale,np.float16(6e-8))
    return np.clip(np.rint(v/scale.astype(np.float32)[:,None]),-127,127).astype(np.int8),scale

class Weights:
    """Random numbers under the names of the ggml file, in its order of dimensions."""
    def __init__(self):self.made={};self.whole={};self.rng=np.random.default_rng(1)
    def __call__(self,name,*shape):
        self.made[name]=self.rng.standard_normal(shape,dtype=np.float32).astype(np.float16).astype(np.float32)*np.float32(.0625);return self.made[name]

def build(w):
    @mb.program(input_specs=[mb.TensorSpec(shape=(1,MELS,FRAMES),dtype=types.fp32)],opset_version=ct.target.iOS16)
    def encoder(logmel_data):
        const=lambda name,v:mb.const(val=v,name=name.replace('.','_'))
        def matrix(p,rows,columns):
            w.whole[p]=q,s=whole(w(p,rows,columns))
            return mb.constexpr_affine_dequantize(quantized_data=q[:,:,None,None],zero_point=np.int8(0),scale=s,axis=np.int32(0),name=p.replace('.','_'))
        def linear(x,p,bias=True):
            rows,columns=(STATE if not p.endswith('mlp.0') else 4*STATE),(STATE if not p.endswith('mlp.2') else 4*STATE)
            return mb.conv(x=x,weight=matrix(p+'.weight',rows,columns),pad_type='valid',**({'bias':const(p+'.bias',w(p+'.bias',rows).astype(np.float16))} if bias else {}))
        norm=lambda x,p:mb.layer_norm(x=x,axes=[1],epsilon=np.float16(1e-5),gamma=const(p+'.weight',w(p+'.weight',STATE).astype(np.float16)),beta=const(p+'.bias',w(p+'.bias',STATE).astype(np.float16)))
        x=mb.expand_dims(x=mb.cast(x=logmel_data,dtype='fp16'),axes=[2])
        for i,(inputs,stride) in enumerate(((MELS,1),(STATE,2)),1):
            p=f'encoder.conv{i}'
            x=mb.gelu(x=mb.conv(x=x,weight=const(p+'.weight',w(p+'.weight',STATE,inputs,3)[:,:,None,:].astype(np.float16)),bias=const(p+'.bias',w(p+'.bias',STATE).astype(np.float16)),strides=[1,stride],pad_type='custom',pad=[0,0,1,1]),mode='EXACT')
        x=mb.add(x=x,y=const('encoder.positional_embedding',np.ascontiguousarray(w('encoder.positional_embedding',CTX,STATE).T[None,:,None,:]).astype(np.float16)))
        for n in range(LAYERS):
            p=f'encoder.blocks.{n}.'
            y=norm(x,p+'attn_ln');size=[1,HEADS,STATE//HEADS,CTX]
            q=mb.reshape(x=linear(y,p+'attn.query'),shape=size);k=mb.reshape(x=linear(y,p+'attn.key',False),shape=size);v=mb.reshape(x=linear(y,p+'attn.value'),shape=size)
            # Scaled before the product, which would not fit half precision everywhere.
            a=mb.softmax(x=mb.matmul(x=mb.mul(x=q,y=np.float16((STATE//HEADS)**-.5)),y=k,transpose_x=True),axis=-1)
            y=mb.reshape(x=mb.matmul(x=v,y=a,transpose_y=True),shape=[1,STATE,1,CTX])
            x=mb.add(x=x,y=linear(y,p+'attn.out'))
            x=mb.add(x=x,y=linear(mb.gelu(x=linear(norm(x,p+'mlp_ln'),p+'mlp.0'),mode='EXACT'),p+'mlp.2'))
        x=norm(x,'encoder.ln_post')
        return mb.cast(x=mb.transpose(x=mb.squeeze(x=x,axes=[2]),perm=[0,2,1]),dtype='fp32',name='output')
    return encoder

def main():
    a=argparse.ArgumentParser();a.add_argument('--check');a=a.parse_args()
    w=Weights();model=ct.convert(build(w),convert_to='mlprogram',minimum_deployment_target=ct.target.iOS16,compute_precision=ct.precision.FLOAT32,skip_model_load=True)
    with tempfile.TemporaryDirectory() as d:
        model.save(d+'/m.mlpackage');data=Path(d)/'m.mlpackage/Data/com.apple.CoreML';spec=(data/'model.mlmodel').read_bytes();blob=(data/'weights/weight.bin').read_bytes()
    # Every weight is found again by its numbers, so the map cannot name the wrong one.
    count,version=struct.unpack_from('<II',blob);assert version==2
    find={}
    for n,v in w.made.items():
        if n in w.whole:find[w.whole[n][0].tobytes()]=(n,'whole');find[w.whole[n][1].tobytes()]=(n,'scale')
        elif 'positional' in n:find[np.ascontiguousarray(v.T).astype(np.float16).tobytes()]=(n,'turned')
        else:find[v.astype(np.float16).tobytes()]=(n,'half')
    rows=[];at=64
    for _ in range(count):
        sentinel,kind,size,offset=struct.unpack_from('<IIQQ',blob,at);assert sentinel==0xDEADBEEF
        name,how=find.pop(blob[offset:offset+size]);assert kind==(WHOLE if how=='whole' else HALF),(kind,how)
        rows.append((offset,size//(1 if how=='whole' else 2),how,name));at=(offset+size+63)//64*64
    assert at>=len(blob)>at-64 and not find,(at,len(blob),len(find))
    (HERE/'speech.program').write_bytes(spec);(HERE/'speech.map').write_text(f'{len(blob)}\n'+''.join(f'{o} {n} {h} {name}\n' for o,n,h,name in rows))
    print(len(rows),'weights,',len(blob),'bytes; the program has',len(spec))
    if a.check:
        out=Path(a.check);out.mkdir(parents=True,exist_ok=True);(out/'weight.bin').write_bytes(blob)
        with (out/'random.ggml').open('wb') as f:
            f.write(struct.pack('<12i',0x67676d6c,51866,CTX,STATE,HEADS,LAYERS,448,STATE,HEADS,4,MELS,1));f.write(struct.pack('<2i',MELS,2)+bytes(MELS*2*4));f.write(struct.pack('<i',1)+struct.pack('<i',1)+b'a')
            for name,v in w.made.items():
                v=v.reshape(-1,*(1,)*(v.ndim<2)) if name.startswith('encoder.conv') and name.endswith('.bias') else v;half=v.ndim>1 and 'positional' not in name and not name.endswith('.bias')
                f.write(struct.pack('<3i',v.ndim,len(name),int(half))+struct.pack(f'<{v.ndim}i',*v.shape[::-1])+name.encode());f.write(v.astype(np.float16 if half else np.float32).tobytes())
if __name__=='__main__':main()
