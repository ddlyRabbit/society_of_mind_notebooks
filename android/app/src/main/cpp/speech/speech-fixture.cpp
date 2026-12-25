#include "speech-engine.h"
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
int main(int argc,char** argv) {
  if(argc!=3) return 2;
  try {
    std::ifstream file(argv[2], std::ios::binary);
    if(!file) return 2;
    std::vector<float> samples;
    unsigned char lo,hi;
    while(file.read(reinterpret_cast<char*>(&lo),1) && file.read(reinterpret_cast<char*>(&hi),1)) {
      if(samples.size()>=400000) throw std::runtime_error("Clip too large");
      auto n=static_cast<short>(static_cast<unsigned>(lo)|(static_cast<unsigned>(hi)<<8));samples.push_back(n/32768.f);
    }
    som_speech::Engine engine(argv[1],4,false);
    std::cout<<engine.transcribe(samples,"auto")<<"\n";
    std::cout<<engine.transcribe(std::vector<float>(16000),"auto")<<"\n";
    try { engine.transcribe({},"auto"); return 3; } catch(const std::invalid_argument&) {}
    engine.cancel();
    try { engine.transcribe(samples,"auto"); return 4; } catch(const std::runtime_error&) {}
    return 0;
  }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
