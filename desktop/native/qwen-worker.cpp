#include "worker-io.h"
#include "SomQwen.h"
int main(int argc,char**argv){
 binary_stdio();if(argc!=2)return 2;
 try{for(;;){uint32_t a,b;if(!read_u32(a))break;if(!read_u32(b)||!a||a>16000||!b||b>24000)return 3;std::string prompt=read_bytes(a,16000),grammar=read_bytes(b,24000);if(prompt.find('\0')!=std::string::npos||grammar.find('\0')!=std::string::npos)return 4;
  char out[16385]={};int32_t backend=0;int32_t n=som_qwen_select(argv[1],prompt.c_str(),grammar.c_str(),0,nullptr,nullptr,out,sizeof(out),&backend);
  if(n<=0||n>=int32_t(sizeof(out))||backend!=1)return 5;write_bytes(std::string(out,n));}
  som_qwen_release();
 }catch(...){return 6;}return 0;
}
