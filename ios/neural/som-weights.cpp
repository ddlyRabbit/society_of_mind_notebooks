// speech.map names the place of every weight in Core ML's file; this fills them in from whisper's own file.
// See make_encoder.py, which made the map and shows the same sums in Python.
#include "ggml.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>
#include "som-neural.h"
namespace {
struct Place {uint64_t offset=0,count=0;};
struct Places {std::string how;Place main,scale;};
void need(bool ok){if(!ok)throw std::runtime_error("Not the speech model that the map was made for");}
void write(const char* model,const char* map,const char* weights){
 std::map<std::string,Places> places;uint64_t total=0;uint32_t entries=0;
 {std::ifstream in(map);need(bool(in>>total)&&total>64&&total<(uint64_t(1)<<30));Place p;std::string how,name;
  while(in>>p.offset>>p.count>>how>>name){const int wide=how=="whole"?1:2;need(p.offset%64==0&&p.offset>=128&&p.count>0&&p.count<=total&&p.offset+wide*p.count<=total);
   auto& at=places[name];entries++;if(how=="scale"){need(!at.scale.count);at.scale=p;}else{need(!at.main.count&&(how=="whole"||how=="half"||how=="turned"));at.main=p;at.how=how;}}}
 need(!places.empty());for(const auto& p:places)need(p.second.main.count&&(p.second.how=="whole")==(p.second.scale.count>0));
 std::ifstream in(model,std::ios::binary);const auto number=[&]{int32_t v=0;in.read(reinterpret_cast<char*>(&v),4);need(bool(in));return v;};
 need(number()==0x67676d6c);for(int i=0;i<11;i++)number();
 const int64_t mels=number(),bins=number();need(mels==128&&bins>0&&bins<1000);in.seekg(mels*bins*4,std::ios::cur);
 const int words=number();need(words>0&&words<100000);for(int i=0;i<words;i++){const int n=number();need(n>=0&&n<1000);in.seekg(n,std::ios::cur);}
 std::ofstream out(weights,std::ios::binary|std::ios::trunc);const auto put=[&](uint64_t at,const void* data,size_t bytes){out.seekp(at);out.write(static_cast<const char*>(data),bytes);if(!out)throw std::runtime_error("The Neural Engine file could not be written");};
 // Core ML's weight file: a head, then for each weight 64 bytes that describe it, and the numbers.
 const auto weight=[&](const Place& p,uint32_t kind,const void* data,size_t bytes){
  struct{uint32_t mark=0xDEADBEEF,kind=0;uint64_t size=0,offset=0,unused[5]={};} about;static_assert(sizeof about==64,"64 bytes describe a weight");
  about.kind=kind;about.size=bytes;about.offset=p.offset;put(p.offset-64,&about,64);put(p.offset,data,bytes);};
 uint32_t head[16]={entries,2};put(0,head,64);
 std::vector<char> raw;std::vector<float> values,other;std::vector<ggml_fp16_t> halves;std::vector<int8_t> bytes8;
 while(in.peek()!=std::char_traits<char>::eof()){
  const int dims=number(),length=number(),type=number();need(dims>=1&&dims<=3&&length>0&&length<200&&type>=0&&type<GGML_TYPE_COUNT);
  int64_t count=1,first=1,rows=1;for(int i=0;i<dims;i++){const int n=number();need(n>0&&n<=100000);count*=n;if(i==0)first=n;else rows*=n;}
  std::string name(length,0);in.read(&name[0],length);need(bool(in)&&count<(int64_t(1)<<28));
  const auto kind=static_cast<ggml_type>(type);need(ggml_blck_size(kind)>0&&first%ggml_blck_size(kind)==0);const size_t size=ggml_row_size(kind,first)*rows;
  const auto found=places.find(name);if(found==places.end()){in.seekg(size,std::ios::cur);continue;}
  const Places p=found->second;places.erase(found);need(uint64_t(count)==p.main.count);raw.resize(size);in.read(raw.data(),size);need(bool(in));values.resize(count);
  if(kind==GGML_TYPE_F32)std::memcpy(values.data(),raw.data(),size);
  else{const auto* traits=ggml_get_type_traits(kind);need(traits&&traits->to_float);traits->to_float(raw.data(),values.data(),count);}
  if(p.how=="whole"){
   need(uint64_t(rows)==p.scale.count);bytes8.resize(count);halves.resize(rows);
   for(int64_t r=0;r<rows;r++){
    const float* from=values.data()+r*first;float most=0;for(int64_t i=0;i<first;i++)most=std::max(most,std::fabs(from[i]));
    halves[r]=ggml_fp32_to_fp16(most/127.0f);if(!halves[r])halves[r]=1;const float unit=ggml_fp16_to_fp32(halves[r]);
    for(int64_t i=0;i<first;i++)bytes8[r*first+i]=int8_t(std::max(-127.0f,std::min(127.0f,std::nearbyint(from[i]/unit))));
   }
   weight(p.main,4,bytes8.data(),count);weight(p.scale,1,halves.data(),2*rows);continue;
  }
  if(p.how=="turned"){other.resize(count);for(int64_t r=0;r<rows;r++)for(int64_t c=0;c<first;c++)other[c*rows+r]=values[r*first+c];values.swap(other);}
  halves.resize(count);ggml_fp32_to_fp16_row(values.data(),halves.data(),count);weight(p.main,1,halves.data(),2*count);
 }
 need(places.empty());out.seekp(0,std::ios::end);const uint64_t end=out.tellp();need(end<=total);
 if(end<total){const std::vector<char> rest(total-end);put(end,rest.data(),rest.size());}
 out.close();if(!out)throw std::runtime_error("The Neural Engine file could not be written");
}
}
extern "C" int som_neural_weights(const char* model,const char* map,const char* weights){try{write(model,map,weights);return 0;}catch(const std::exception&){return 1;}}
