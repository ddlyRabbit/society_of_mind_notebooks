// Trial only: asks the speech model small questions about a piece of sound, one line of stdin each.
#include "whisper.h"
#include "ggml-backend.h"
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>
#include <vector>
#include <algorithm>
#include <cstring>
using namespace std;static double now(){return chrono::duration<double,milli>(chrono::steady_clock::now().time_since_epoch()).count();}
static string q(const string&s){string r="\"";for(unsigned char c:s){if(c=='"'||c=='\\'){r+='\\';r+=c;}else if(c<32)r+=' ';else r+=c;}return r+'"';}
static float som_p=0;static void quiet(enum ggml_log_level,const char*m,void*){const char*t=m?strstr(m,"auto-detected language: "):nullptr;if(t){char c[32];sscanf(t,"auto-detected language: %31s (p = %f)",c,&som_p);}}
int main(int argc,char**argv){
 whisper_log_set(quiet,nullptr);auto cp=whisper_context_default_params();cp.use_gpu=false;cp.flash_attn=getenv("FLASH")!=nullptr;auto*c=whisper_init_from_file_with_params(argv[1],cp);if(!c)return 1;
 auto vp=whisper_vad_default_context_params();vp.n_threads=1;vp.use_gpu=false;auto*v=whisper_vad_init_from_file_with_params(argv[2],vp);if(!v)return 2;
 const int T=4;vector<float> all,cur;string line;const int L=whisper_lang_max_id()+1;
 while(getline(cin,line)){istringstream in(line);string op;in>>op;ostringstream o;o<<"{";double t=now();
  if(op=="L"){string p;in>>p;ifstream f(p,ios::binary);vector<char> b((istreambuf_iterator<char>(f)),{});all.resize(b.size()/2);for(size_t i=0;i<all.size();i++)all[i]=reinterpret_cast<int16_t*>(b.data())[i]/32768.f;o<<"\"n\":"<<all.size();}
  else if(op=="W"){size_t a,b;in>>a>>b;b=min(b,all.size());cur.assign(all.begin()+a,all.begin()+b);whisper_vad_detect_speech(v,cur.data(),cur.size());o<<"\"vad\":[";int n=whisper_vad_n_probs(v);for(int i=0;i<n;i++){char x[16];snprintf(x,16,"%s%.2f",i?",":"",whisper_vad_probs(v)[i]);o<<x;}o<<"]";}
  else if(op=="E"){whisper_pcm_to_mel(c,cur.data(),cur.size(),T);whisper_encode(c,0,T);o<<"\"ok\":1";}
  else if(op=="P"){int a,n;in>>a>>n;vector<float> p(L);whisper_som_probs(c,a,n,T,p.data());vector<int> id(L);for(int i=0;i<L;i++)id[i]=i;sort(id.begin(),id.end(),[&](int x,int y){return p[x]>p[y];});o<<"\"en\":"<<p[whisper_lang_id("en")]<<",\"hi\":"<<p[whisper_lang_id("hi")]<<",\"ur\":"<<p[whisper_lang_id("ur")]<<",\"top\":[";for(int i=0;i<3;i++)o<<(i?",":"")<<"["<<q(whisper_lang_str(id[i]))<<","<<p[id[i]]<<"]";o<<"]";}
  else if(op=="Q"||op=="F"){string lang;double t0=0,t1=30;in>>lang>>t0>>t1;auto w=whisper_full_default_params(WHISPER_SAMPLING_GREEDY);w.n_threads=T;w.no_context=true;w.print_progress=w.print_realtime=w.print_timestamps=w.print_special=false;w.language=lang.c_str();w.suppress_nst=true;w.audio_ctx=1500;w.temperature=0;w.temperature_inc=0;w.greedy.best_of=1;
   static double A,B;A=t0;B=t1;const bool keep=op=="Q";
   if(!keep){if(t0>1)w.audio_ctx=int(t0);}
   if(keep){setenv("SOM_KEEP","1",1);w.duration_ms=0;if(t0>0)w.max_initial_ts=0;
    // Starts at a moment, and ends at the first mark at or after another.
    w.logits_filter_callback=[](whisper_context*c,whisper_state*,const whisper_token_data*x,int n,float*l,void*){const int beg=whisper_token_beg(c),N=whisper_n_vocab(c);if(n==0&&A>0){for(int i=0;i<N;i++)if(i!=beg+int(A*50))l[i]=-INFINITY;}
     if(n>1&&x[n-1].id>=beg&&(x[n-1].id-beg)*.02>=B-.1)for(int i=0;i<N;i++)if(i!=whisper_token_eot(c))l[i]=-INFINITY;};}
   int rc=whisper_full(c,w,keep?nullptr:cur.data(),keep?0:cur.size());setenv("SOM_KEEP","0",1);
   if(lang=="auto"){o<<"\"p\":"<<som_p<<",";}
   o<<"\"rc\":"<<rc<<",\"lang\":"<<q(whisper_full_lang_id(c)>=0?whisper_lang_str(whisper_full_lang_id(c)):"?")<<",\"segments\":[";
   for(int i=0;i<whisper_full_n_segments(c);i++){double s=0,least=1;int k=0;for(int j=0;j<whisper_full_n_tokens(c,i);j++)if(whisper_full_get_token_id(c,i,j)<whisper_token_eot(c)){double p=max(1e-8f,whisper_full_get_token_p(c,i,j));s+=log(p);least=min(least,p);k++;}
    o<<(i?",":"")<<"["<<whisper_full_get_segment_t0(c,i)*.01<<","<<whisper_full_get_segment_t1(c,i)*.01<<","<<q(whisper_full_get_segment_text(c,i))<<","<<(k?exp(s/k):0)<<","<<whisper_full_get_segment_no_speech_prob(c,i)<<","<<k<<"]";}
   o<<"]";}
  else o<<"\"error\":1";
  o<<",\"ms\":"<<(now()-t)<<"}";cout<<o.str()<<endl;
 }
}
