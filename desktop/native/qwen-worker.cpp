#include "worker-io.h"
#include "SomQwen.h"
#include <cstring>
// som-desktop-qwen <model> [eyes=<picture part>] [gpu]. With gpu it answers only from the
// graphics chip, and exits when there is none with room, so the app can start a CPU one.
// A request is prompt length, grammar length, prompt, grammar. One about a picture opens
// with 0 and has the picture's length and bytes too.
int main(int argc,char**argv){
 binary_stdio();if(argc<2||argc>4)return 2;bool gpu=false;std::string eyes;
 for(int i=2;i<argc;i++){if(std::strcmp(argv[i],"gpu")==0)gpu=true;else if(std::strncmp(argv[i],"eyes=",5)==0)eyes=argv[i]+5;else return 2;}
 try{for(;;){uint32_t a,b,p=0;if(!read_u32(a))break;const bool look=a==0;if(look&&(eyes.empty()||!read_u32(a)))return 3;if(!read_u32(b)||(look&&!read_u32(p))||!a||a>16000||!b||b>24000||(look&&(!p||p>(4u<<20))))return 3;std::string prompt=read_bytes(a,16000),grammar=read_bytes(b,24000),picture=read_bytes(p,4u<<20);if(prompt.find('\0')!=std::string::npos||grammar.find('\0')!=std::string::npos)return 4;
  char out[16385]={};int32_t backend=0,n=-1;
#ifdef SOM_QWEN_PICTURES
  if(look)n=som_qwen_read(argv[1],eyes.c_str(),prompt.c_str(),grammar.c_str(),reinterpret_cast<const unsigned char*>(picture.data()),picture.size(),gpu?1:0,nullptr,nullptr,out,sizeof(out),&backend);else
#endif
  if(!look)n=som_qwen_select(argv[1],prompt.c_str(),grammar.c_str(),gpu?1:0,nullptr,nullptr,out,sizeof(out),&backend);
  // 7: the graphics chip could not load or run the model.
  if(gpu&&(n==-12||n==-3||n==-6||n==-8||(n>0&&backend!=2)))return 7;
  if(n<=0||n>=int32_t(sizeof(out))||backend!=(gpu?2:1))return 5;write_bytes(std::string(out,n));}
  som_qwen_release();
 }catch(...){return 6;}return 0;
}
