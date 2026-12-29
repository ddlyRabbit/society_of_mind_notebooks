#include <cstdlib>
#include <cstring>
#include <iostream>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <intrin.h>
#elif defined(__x86_64__) || defined(__i386__)
#include <cpuid.h>
#endif
#if defined(_WIN32) && defined(_M_X64)
#ifdef __clang__
__attribute__((target("xsave")))
#endif
static unsigned long long som_xgetbv(){return _xgetbv(0);}
#endif
int main(int argc,char**argv){
#ifdef _WIN32
 // --end <process> <seconds>: the app has saved everything and closes. If it is still there after
 // that time, it is ended. The handle belongs to that process, not to a later one with its number.
 if(argc==4&&std::strcmp(argv[1],"--end")==0){HANDLE p=OpenProcess(SYNCHRONIZE|PROCESS_TERMINATE,FALSE,std::strtoul(argv[2],nullptr,10));if(!p)return 0;if(WaitForSingleObject(p,1000*std::strtoul(argv[3],nullptr,10))==WAIT_TIMEOUT)TerminateProcess(p,1);CloseHandle(p);return 0;}
#else
 (void)argc;(void)argv;
#endif
 bool cpu=false;
#if defined(_WIN32) && (defined(_M_ARM64)||defined(__aarch64__))
 // What the chip has beyond the first 64-bit Arm. Windows may not know a newer one, and says no.
 const bool dot=IsProcessorFeaturePresent(43),matrix=dot&&IsProcessorFeaturePresent(66);
 std::cout<<"{\"arm\":\""<<(matrix?"i8mm":dot?"dotprod":"portable")<<"\",\"gpuVerified\":false}\n";return 0;
#elif defined(_MSC_VER) && (defined(_M_X64)||defined(_M_IX86))
 int r[4];__cpuid(r,0);if(r[0]>=7){__cpuid(r,1);unsigned c=unsigned(r[2]);if((c&(1u<<27))&&(c&(1u<<28))&&(c&(1u<<12))&&(c&(1u<<29))&&(som_xgetbv()&6)==6){__cpuidex(r,7,0);cpu=(unsigned(r[1])&(1u<<5))&&(unsigned(r[1])&(1u<<8));}}
#elif defined(__x86_64__) || defined(__i386__)
 unsigned a,b,c,d;if(__get_cpuid(1,&a,&b,&c,&d)&&(c&bit_OSXSAVE)&&(c&bit_AVX)&&(c&bit_FMA)&&(c&bit_F16C)){unsigned lo,hi;__asm__ volatile("xgetbv":"=a"(lo),"=d"(hi):"c"(0));if((lo&6)==6&&__get_cpuid_count(7,0,&a,&b,&c,&d))cpu=(b&bit_AVX2)&&(b&bit_BMI2);}
#endif
 std::cout<<"{\"avx2\":"<<(cpu?"true":"false")<<",\"gpuVerified\":false}\n";return 0;
}
