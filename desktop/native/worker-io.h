#pragma once
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>
#include <stdexcept>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#include <cstdlib>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif
inline void binary_stdio(){
#ifdef _WIN32
 // An engine that stops says so by its exit code; Windows shows no window about it. And it keeps its full
 // speed: Windows 11 slows down programs without a window, and this one works for somebody who waits.
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX|SEM_NOOPENFILEERRORBOX);_set_abort_behavior(0,_WRITE_ABORT_MSG|_CALL_REPORTFAULT);
 PROCESS_POWER_THROTTLING_STATE speed={PROCESS_POWER_THROTTLING_CURRENT_VERSION,PROCESS_POWER_THROTTLING_EXECUTION_SPEED,0};SetProcessInformation(GetCurrentProcess(),ProcessPowerThrottling,&speed,sizeof speed);
 _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
#endif
}
inline bool read_u32(uint32_t& n){unsigned char b[4];if(!std::cin.read(reinterpret_cast<char*>(b),4))return false;n=uint32_t(b[0])|(uint32_t(b[1])<<8)|(uint32_t(b[2])<<16)|(uint32_t(b[3])<<24);return true;}
inline std::string read_bytes(uint32_t n,uint32_t maximum){if(n>maximum)throw std::runtime_error("invalid request bound");std::string b(n,'\0');if(n&&!std::cin.read(b.data(),n))throw std::runtime_error("truncated request");return b;}
inline void write_bytes(const std::string& s){if(s.size()>2097152)throw std::runtime_error("oversize response");uint32_t n=static_cast<uint32_t>(s.size());unsigned char b[4]={static_cast<unsigned char>(n),static_cast<unsigned char>(n>>8),static_cast<unsigned char>(n>>16),static_cast<unsigned char>(n>>24)};std::cout.write(reinterpret_cast<char*>(b),4);std::cout.write(s.data(),s.size());std::cout.flush();}
