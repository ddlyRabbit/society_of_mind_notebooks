#include "wire.h"
#include <QCoreApplication>
#include <QFile>
#include <QJsonDocument>
#include <iostream>
int main(int argc,char **argv){
  QCoreApplication app(argc,argv);
  try{
    auto point=QJsonObject{{"x",.123456789012345},{"y",.789},{"pressure",.45}};
    QJsonObject add{{"id","s"},{"doc","doc"},{"page","p"},{"time",10},{"kind","add"},{"stroke",QJsonObject{{"id","s"},{"tool","pen"},{"color","#202020"},{"width",.003},{"points",QJsonArray{point}}}}};
    QJsonObject erase{{"id","e"},{"doc","doc"},{"page","p"},{"time",9},{"kind","erase"},{"targets",QJsonArray{"s"}}};
    QJsonArray ops{add,erase};auto bin=Wire::encode(ops);
    if(Wire::decode(bin)!=ops||!Wire::materialize(ops).isEmpty())return 1;
    const auto hash=Wire::hash(bin),path=QString("i/doc/p/")+hash.left(32)+".bin";
    if(Wire::parsePhysical(Wire::physical(path,hash))!=QStringList{path,hash})return 2;
    bool rejected=false;try{Wire::decode(bin.chopped(1));}catch(...){rejected=true;}if(!rejected)return 3;
    if(argc==3){QFile in(argv[1]),out(argv[2]);if(!in.open(QIODevice::ReadOnly)||!out.open(QIODevice::WriteOnly))return 4;auto shared=Wire::decode(in.readAll());out.write(Wire::encode(shared));}
    std::cout<<"WINK codec, deletion and path checks passed\n";return 0;
  }catch(const std::exception &e){std::cerr<<e.what()<<"\n";return 5;}
}
