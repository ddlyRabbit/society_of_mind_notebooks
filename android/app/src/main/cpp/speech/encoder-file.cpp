#include "encoder-file.h"
#include "ggml.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <map>
#include <sstream>
#include <stdexcept>
#include <vector>
namespace som_speech {
namespace {
void need(bool ok){if(!ok)throw std::runtime_error("Not the speech model that this encoder was made for");}
}
void write_encoder(const std::string& model,const std::string& head,const std::string& map,const std::string& to,const std::function<bool()>& stopped){
 std::multimap<std::string,std::pair<std::string,uint64_t>> places;uint64_t whole=0,rows=0;
 {std::istringstream in(map);need(bool(in>>whole>>rows)&&whole>head.size()&&whole<(uint64_t(1)<<30)&&rows>0&&rows<5000);std::string kind,name;uint64_t at;while(in>>at>>kind>>name)places.insert({name,{kind,at}});need(places.size()==rows);}
 std::ifstream in(model,std::ios::binary);const auto number=[&]{int32_t v=0;in.read(reinterpret_cast<char*>(&v),4);need(bool(in));return v;};
 need(number()==0x67676d6c);for(int i=0;i<11;i++)number();
 const int64_t mels=number(),bins=number();need(mels==128&&bins>0&&bins<1000);in.seekg(mels*bins*4,std::ios::cur);
 const int words=number();need(words>0&&words<100000);for(int i=0;i<words;i++){const int n=number();need(n>=0&&n<1000);in.seekg(n,std::ios::cur);}
 std::ofstream out(to,std::ios::binary|std::ios::trunc);const auto put=[&](uint64_t at,const void* data,uint64_t bytes){need(at+bytes<=whole);out.seekp(at);out.write(static_cast<const char*>(data),bytes);if(!out)throw std::runtime_error("No room for the speech engine's file");};
 put(0,head.data(),head.size());std::vector<char> raw;std::vector<float> values,other,scales;std::vector<int8_t> whole_numbers;
 while(in.peek()!=std::char_traits<char>::eof()){
  if(stopped&&stopped())throw std::runtime_error("Native speech cancelled");
  const int dims=number(),length=number(),type=number();need(dims>=1&&dims<=3&&length>0&&length<200&&type>=0&&type<GGML_TYPE_COUNT);
  int64_t ne[3]={1,1,1},count=1;for(int i=0;i<dims;i++){ne[i]=number();need(ne[i]>0&&ne[i]<=100000);count*=ne[i];need(count<(int64_t(1)<<28));}
  std::string name(length,0);in.read(&name[0],length);const auto kind=static_cast<ggml_type>(type);need(bool(in)&&ggml_blck_size(kind)>0&&ne[0]%ggml_blck_size(kind)==0);const size_t bytes=ggml_row_size(kind,ne[0])*(count/ne[0]);
  const auto found=places.equal_range(name);if(found.first==found.second){in.seekg(bytes,std::ios::cur);continue;}
  raw.resize(bytes);in.read(raw.data(),bytes);need(bool(in));values.resize(count);
  if(kind==GGML_TYPE_F32)std::memcpy(values.data(),raw.data(),bytes);else{const auto* t=ggml_get_type_traits(kind);need(t&&t->to_float);t->to_float(raw.data(),values.data(),count);}
  for(auto p=found.first;p!=found.second;++p){
   const std::string& what=p->second.first;const uint64_t at=p->second.second;
   if(what=="float")put(at,values.data(),4*count);
   else if(what=="turned"){ // A filter: LiteRT has its channels last.
    other.resize(count);for(int64_t o=0;o<ne[2];o++)for(int64_t i=0;i<ne[1];i++)for(int64_t k=0;k<ne[0];k++)other[(o*ne[0]+k)*ne[1]+i]=values[(o*ne[1]+i)*ne[0]+k];put(at,other.data(),4*count);
   }else{ // A matrix in whole numbers, each row with its own scale.
    need(what=="int8"||what=="scale");const int64_t n=ne[0],m=count/n;scales.resize(m);for(int64_t r=0;r<m;r++){float top=0;for(int64_t i=0;i<n;i++)top=std::max(top,std::fabs(values[r*n+i]));scales[r]=std::max(top,1e-9f)/127.f;}
    if(what=="scale"){put(at,scales.data(),4*m);continue;}
    whole_numbers.resize(count);for(int64_t r=0;r<m;r++){const float s=scales[r];for(int64_t i=0;i<n;i++)whole_numbers[r*n+i]=static_cast<int8_t>(std::max(-127.f,std::min(127.f,std::nearbyint(values[r*n+i]/s))));}
    put(at,whole_numbers.data(),count);
   }
  }
  places.erase(found.first,found.second);
 }
 need(places.empty());out.seekp(0,std::ios::end);if(uint64_t(out.tellp())<whole)put(whole-1,"",1);out.close();if(!out)throw std::runtime_error("No room for the speech engine's file");
}
}
