#include <iostream>
#if defined(_MSC_VER)
#include <intrin.h>
#elif defined(__x86_64__) || defined(__i386__)
#include <cpuid.h>
#endif
int main(){
 bool cpu=false;
#if defined(_MSC_VER) && (defined(_M_X64)||defined(_M_IX86))
 int r[4];__cpuid(r,0);if(r[0]>=7){__cpuid(r,1);unsigned c=unsigned(r[2]);if((c&(1u<<27))&&(c&(1u<<28))&&(c&(1u<<12))&&(c&(1u<<29))&&(_xgetbv(0)&6)==6){__cpuidex(r,7,0);cpu=(unsigned(r[1])&(1u<<5))&&(unsigned(r[1])&(1u<<8));}}
#elif defined(__x86_64__) || defined(__i386__)
 unsigned a,b,c,d;if(__get_cpuid(1,&a,&b,&c,&d)&&(c&bit_OSXSAVE)&&(c&bit_AVX)&&(c&bit_FMA)&&(c&bit_F16C)){unsigned lo,hi;__asm__ volatile("xgetbv":"=a"(lo),"=d"(hi):"c"(0));if((lo&6)==6&&__get_cpuid_count(7,0,&a,&b,&c,&d))cpu=(b&bit_AVX2)&&(b&bit_BMI2);}
#endif
 std::cout<<"{\"avx2\":"<<(cpu?"true":"false")<<",\"gpuVerified\":false}\n";return 0;
}
