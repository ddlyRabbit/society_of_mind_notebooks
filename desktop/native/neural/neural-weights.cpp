#include "neural-weights.h"
#include "ggml.h"
#include <cstdint>
#include <cstring>
#include <fstream>
#include <map>
#include <stdexcept>
#include <vector>
namespace {
struct Place {uint64_t offset,count;bool turned;};
void need(bool ok){if(!ok)throw std::runtime_error("Not the speech model that the Neural Engine map was made for");}
}
void write_neural_weights(const std::string& model,const std::string& map,const std::string& weights,int size){
 const bool described=size==0;const uint64_t unit=described?1:size,wide=size==4?4:2; // What a place in the map counts, and one number.
 std::map<std::string,Place> places;uint64_t total=0;
 {std::ifstream in(map);need(bool(in>>total)&&total>64&&total<(uint64_t(2)<<30));Place p;std::string name;
  while(in>>p.offset>>p.count>>p.turned>>name){need(p.offset%64==0&&(!described||p.offset>=128)&&p.count>0&&p.count<=total&&p.offset+(described?2:1)*p.count<=total);places[name]=p;}}
 need(!places.empty());
 std::ifstream in(model,std::ios::binary);const auto number=[&]{int32_t v=0;in.read(reinterpret_cast<char*>(&v),4);need(bool(in));return v;};
 need(number()==0x67676d6c);for(int i=0;i<11;i++)number();
 const int64_t mels=number(),bins=number();need(mels==128&&bins>0&&bins<1000);in.seekg(mels*bins*4,std::ios::cur);
 const int words=number();need(words>0&&words<100000);for(int i=0;i<words;i++){const int n=number();need(n>=0&&n<1000);in.seekg(n,std::ios::cur);}
 std::ofstream out(weights,std::ios::binary|std::ios::trunc);const auto put=[&](uint64_t at,const void* data,size_t bytes){out.seekp(at);out.write(static_cast<const char*>(data),bytes);if(!out)throw std::runtime_error("The Neural Engine file could not be written");};
 // Core ML's blob file: a head, then for each weight 64 bytes that describe it and the numbers.
 uint32_t head[16]={uint32_t(places.size()),2};if(described)put(0,head,64);
 std::vector<char> raw;std::vector<float> values,other;std::vector<ggml_fp16_t> halves;size_t done=0;
 while(in.peek()!=std::char_traits<char>::eof()){
  const int dims=number(),length=number(),type=number();need(dims>=1&&dims<=3&&length>0&&length<200&&type>=0&&type<GGML_TYPE_COUNT);
  int64_t count=1,first=1,rows=1;for(int i=0;i<dims;i++){const int n=number();need(n>0&&n<=100000);count*=n;if(i==0)first=n;else rows*=n;}
  std::string name(length,0);in.read(&name[0],length);need(bool(in)&&count<(int64_t(1)<<28));
  const auto kind=static_cast<ggml_type>(type);need(ggml_blck_size(kind)>0&&first%ggml_blck_size(kind)==0);const size_t bytes=ggml_row_size(kind,first)*rows;
  const auto found=places.find(name);if(found==places.end()){in.seekg(bytes,std::ios::cur);continue;}
  const Place p=found->second;need(uint64_t(count)==p.count);raw.resize(bytes);in.read(raw.data(),bytes);need(bool(in));halves.resize(count);bool whole=true;
  if(kind==GGML_TYPE_F16){std::memcpy(halves.data(),raw.data(),bytes);whole=false;}
  else{
   values.resize(count);if(kind==GGML_TYPE_F32)std::memcpy(values.data(),raw.data(),bytes);
   else{const auto* traits=ggml_get_type_traits(kind);need(traits&&traits->to_float);traits->to_float(raw.data(),values.data(),count);}
   if(p.turned){other.resize(count);for(int64_t r=0;r<rows;r++)for(int64_t c=0;c<first;c++)other[c*rows+r]=values[r*first+c];values.swap(other);}
   ggml_fp32_to_fp16_row(values.data(),halves.data(),count);
  }
  need(kind!=GGML_TYPE_F16||!p.turned);
  if(!described){
   if(size==4&&!whole){values.resize(count);ggml_fp16_to_fp32_row(halves.data(),values.data(),count);}
   put(p.offset*unit,size==4?static_cast<const void*>(values.data()):halves.data(),wide*p.count);places.erase(found);done++;continue;
  }
  struct{uint32_t mark=0xDEADBEEF,half=1;uint64_t size,offset,unused[5]={};} about;static_assert(sizeof about==64,"64 bytes describe a weight");about.size=2*p.count;about.offset=p.offset;
  put(p.offset-64,&about,64);put(p.offset,halves.data(),2*p.count);places.erase(found);done++;
 }
 need(places.empty()&&done>0);out.seekp(0,std::ios::end);const uint64_t end=out.tellp(),full=total*unit;need(end<=full);
 if(end<full){const std::vector<char> rest(full-end);put(end,rest.data(),rest.size());}
 out.close();if(!out)throw std::runtime_error("The Neural Engine file could not be written");
}
