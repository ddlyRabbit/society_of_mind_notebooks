#include "SomQwen.h"
#include <iostream>
#include <fstream>
#include <iterator>
#include <string>
int main(int argc,char **argv){
 if(argc!=4)return 2;auto read=[](const char *p){std::ifstream f(p);return std::string(std::istreambuf_iterator<char>(f),{});};auto prompt=read(argv[2]),grammar=read(argv[3]);
 char output[16385];int32_t backend=0;int n=som_qwen_select(argv[1],prompt.c_str(),grammar.c_str(),0,nullptr,nullptr,output,sizeof(output),&backend);
 if(n<0){std::cerr<<"native failure "<<n<<"\n";return 1;}std::cout<<output<<"\n";std::cerr<<"backend="<<backend<<"\n";som_qwen_release();return backend==1?0:1;
}
