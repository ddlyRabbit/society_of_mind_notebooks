#!/usr/bin/env python3
"""Writes encoder-16.onnx, encoder-32.onnx and encoder.map: whisper large-v3-turbo's encoder as an
ONNX program without its weights, for the NPU of a Windows PC.

As on a Mac (see ../neural/make_encoder.py) the app has the weights already, in the model that it
downloads for transcription. On the person's own PC neural-weights.cpp copies them from that file to
encoder.bin, at the places that encoder.map names. Nothing more is downloaded, and no second copy of
the model is published anywhere. Intel's and Qualcomm's NPUs take half precision, AMD's compiler
wants whole numbers and shortens them itself, so there are two programs. Both use one map, which
counts numbers and not bytes.

  pip install onnx numpy
  python3 make_encoder.py               writes the three files

The program has the shape that whisper has when it is exported from PyTorch, which the makers of the
NPUs test their compilers with: matrix products, and the exact Gelu written out."""
from pathlib import Path
import numpy as np
import onnx
from onnx import TensorProto as T, helper as h

HERE=Path(__file__).resolve().parent
MELS,FRAMES,CTX,STATE,HEADS,LAYERS=128,3000,1500,1280,20,32
STEP=32768 # Every weight starts at a multiple of 64 KB, so Windows can use the file where it is.

class Program:
    def __init__(self,kind):self.kind,self.size=kind,{T.FLOAT16:2,T.FLOAT:4}[kind];self.nodes=[];self.given=[];self.rows=[];self.at=0;self.count=0
    def weight(self,name,shape,turned=0):
        """turned: ggml has the matrix the other way round. shape is the one here."""
        n=int(np.prod(shape));t=onnx.TensorProto(name=name,data_type=self.kind,dims=shape,data_location=T.EXTERNAL)
        for k,v in (('location','encoder.bin'),('offset',self.at*self.size),('length',n*self.size)):t.external_data.add(key=k,value=str(v))
        self.given.append(t);self.rows.append((self.at,n,turned,name));self.at+=(n+STEP-1)//STEP*STEP;return name
    def const(self,name,value,kind=None):
        value=np.asarray(value,np.int64 if kind==T.INT64 else np.float16 if self.kind==T.FLOAT16 else np.float32);self.given.append(onnx.numpy_helper.from_array(value,name));return name
    def op(self,kind,*inputs,name=None,**more):
        self.count+=1;out=name or f'{kind.lower()}_{self.count}';self.nodes.append(h.make_node(kind,list(inputs),[out],name=out,**more));return out

def build(kind):
    p=Program(kind);op=p.op
    p.const('half',.5);p.const('one',1);p.const('root2',2**.5);p.const('scale',(STATE//HEADS)**-.5)
    p.const('split',[1,CTX,HEADS,STATE//HEADS],T.INT64);p.const('join',[1,CTX,STATE],T.INT64)
    gelu=lambda x:op('Mul',op('Mul',x,op('Add',op('Erf',op('Div',x,'root2')),'one')),'half')
    def linear(x,n,out=STATE,into=STATE,bias=True):
        y=op('MatMul',x,p.weight(n+'.weight',(into,out),1));return op('Add',y,p.weight(n+'.bias',(out,))) if bias else y
    norm=lambda x,n:op('LayerNormalization',x,p.weight(n+'.weight',(STATE,)),p.weight(n+'.bias',(STATE,)),axis=-1,epsilon=1e-5)
    x='mel'
    for i,(into,stride) in enumerate(((MELS,1),(STATE,2)),1):
        n=f'encoder.conv{i}';x=gelu(op('Conv',x,p.weight(n+'.weight',(STATE,into,3)),p.weight(n+'.bias',(STATE,)),kernel_shape=[3],strides=[stride],pads=[1,1]))
    x=op('Add',op('Transpose',x,perm=[0,2,1]),p.weight('encoder.positional_embedding',(CTX,STATE)))
    for i in range(LAYERS):
        n=f'encoder.blocks.{i}.';y=norm(x,n+'attn_ln');heads=lambda v,perm:op('Transpose',op('Reshape',v,'split'),perm=perm)
        q=heads(linear(y,n+'attn.query'),[0,2,1,3]);k=heads(linear(y,n+'attn.key',bias=False),[0,2,3,1]);v=heads(linear(y,n+'attn.value'),[0,2,1,3])
        # Scaled before the product, which would not fit half precision everywhere.
        y=op('MatMul',op('Softmax',op('MatMul',op('Mul',q,'scale'),k),axis=-1),v)
        x=op('Add',x,linear(op('Reshape',op('Transpose',y,perm=[0,2,1,3]),'join'),n+'attn.out'))
        x=op('Add',x,linear(gelu(linear(norm(x,n+'mlp_ln'),n+'mlp.0',4*STATE)),n+'mlp.2',STATE,4*STATE))
    p.nodes[-1].output[0]=x
    out=norm(x,'encoder.ln_post');p.nodes[-1].output[0]='heard'
    graph=h.make_graph(p.nodes,'whisper_encoder',[h.make_tensor_value_info('mel',kind,(1,MELS,FRAMES))],[h.make_tensor_value_info('heard',kind,(1,CTX,STATE))],p.given)
    m=h.make_model(graph,producer_name='notebooks',opset_imports=[h.make_opsetid('',17)],ir_version=9);return p,m

for kind,size in ((T.FLOAT16,16),(T.FLOAT,32)):
    p,m=build(kind);(HERE/f'encoder-{size}.onnx').write_bytes(m.SerializeToString());print(size,len(p.nodes),'steps,',len(p.rows),'weights,',p.at*p.size,'bytes of weights')
(HERE/'encoder.map').write_text(f'{p.at}\n'+''.join(f'{a} {n} {t} {name}\n' for a,n,t,name in p.rows))
