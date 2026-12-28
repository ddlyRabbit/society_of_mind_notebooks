#pragma once
#include "ggml-backend.h"
#include <cstdio>
#include <string>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#endif
// A PC can have two graphics chips: one that shares the processor's memory, and a card. The app
// asks which there are, tries each, and then names the one to use by its place in this list.
/** False where the computer has no graphics driver. The engine file must not touch the chip then. */
inline bool graphics_driver(){
#if defined(_WIN32)&&defined(SOM_VULKAN)
 // From Windows' own folder, where the driver puts it, and from nowhere else.
 return LoadLibraryExW(L"vulkan-1.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32)!=nullptr;
#else
 return true;
#endif
}
/** The list, as JSON. Free and total are in bytes. */
inline int print_cards(){
 std::string out="[";int index=0;
 if(graphics_driver())for(size_t i=0;i<ggml_backend_dev_count();i++){
  auto* d=ggml_backend_dev_get(i);const auto type=ggml_backend_dev_type(d);if(type!=GGML_BACKEND_DEVICE_TYPE_GPU&&type!=GGML_BACKEND_DEVICE_TYPE_IGPU)continue;
  size_t unused=0,total=0;ggml_backend_dev_memory(d,&unused,&total);const char* text=ggml_backend_dev_description(d);std::string name;
  for(const char* c=text?text:"";*c&&name.size()<80;c++)name+=(*c=='"'||*c=='\\'||static_cast<unsigned char>(*c)<32||static_cast<unsigned char>(*c)>126)?' ':*c;
  bool shared=type==GGML_BACKEND_DEVICE_TYPE_IGPU;
#ifndef SOM_VULKAN
  shared=true; // OpenCL calls every chip a card. A Snapdragon's shares its memory.
#endif
  out+=(index?",":"")+std::string("{\"index\":")+std::to_string(index)+",\"name\":\""+name+"\",\"shared\":"+(shared?"true":"false")+",\"free\":"+std::to_string(unused)+",\"total\":"+std::to_string(total)+"}";index++;
 }
 std::printf("%s]\n",out.c_str());return 0;
}
/** "gpu" or "gpu:1": the place in the list, or -1 for the engine's own choice. -2 when it is neither. */
inline int card_named(const std::string& arg,const std::string& word){
 if(arg==word)return -1;if(arg.size()!=word.size()+2||arg.compare(0,word.size()+1,word+":")!=0||arg.back()<'0'||arg.back()>'9')return -2;return arg.back()-'0';
}
