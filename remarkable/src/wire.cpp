#include "wire.h"
#include <QCryptographicHash>
#include <QJsonDocument>
#include <QRegularExpression>
#include <QUuid>
#include <QtEndian>
#include <cmath>
#include <cstring>
#include <algorithm>
#include <stdexcept>
#include <zlib.h>
#include <QSet>
#include <QMap>
namespace {
constexpr int maxBytes=64*1024*1024, maxPoints=250000, maxOps=100000;
void require(bool v,const char *msg){if(!v)throw std::runtime_error(msg);}
bool digestOk(const QString &s){return QRegularExpression("^[a-f0-9]{64}$").match(s).hasMatch();}
bool idOk(const QString &s){return !s.isEmpty()&&s.size()<=256&&!QRegularExpression("[\\x00-\\x1f]").match(s).hasMatch();}
bool number(const QJsonValue &v,double min,double max){return v.isDouble()&&std::isfinite(v.toDouble())&&v.toDouble()>=min&&v.toDouble()<=max;}
void validate(const QJsonObject &o){
  require(idOk(o["id"].toString())&&idOk(o["doc"].toString()),"Invalid ink identity");
  const auto p=o["page"]; require((p.isString()&&idOk(p.toString()))||(number(p,0,9007199254740991.)&&std::floor(p.toDouble())==p.toDouble()),"Invalid page");
  require(number(o["time"],0,9007199254740991.)&&std::floor(o["time"].toDouble())==o["time"].toDouble(),"Invalid clock");
  auto kind=o["kind"].toString();
  if(kind=="add"){
    auto s=o["stroke"].toObject(); auto pts=s["points"].toArray();
    require(s["id"]==o["id"]&&QStringList{"pen","ballpoint","fountain","pencil","marker","highlighter"}.contains(s["tool"].toString())&&QRegularExpression("^#[0-9a-fA-F]{6}$").match(s["color"].toString()).hasMatch()&&number(s["width"],0,1)&&s["width"].toDouble()>0&&pts.size()>0&&pts.size()<=maxPoints,"Invalid stroke");
    require(!s.contains("nonHandwriting")||s["nonHandwriting"]==true,"Invalid stroke mode");
    for(const auto &x:pts){auto p=x.toObject();require(number(p["x"],0,1)&&number(p["y"],0,1)&&number(p["pressure"],0,1),"Invalid point");}
  }else if(kind=="erase"){
    auto a=o["targets"].toArray();require(!a.isEmpty()&&a.size()<=maxOps,"Invalid erase");
    for(const auto &v:a)require(v.isString()&&idOk(v.toString()),"Invalid erase target");
  }else require(false,"Invalid operation");
}
void put32(QByteArray &b,quint32 x){x=qToLittleEndian(x);b.append(reinterpret_cast<const char*>(&x),4);}
void put64(QByteArray &b,double d){quint64 u;std::memcpy(&u,&d,8);u=qToLittleEndian(u);b.append(reinterpret_cast<const char*>(&u),8);}
QByteArray inflateGzip(const QByteArray &input){
  z_stream z{};require(inflateInit2(&z,15+16)==Z_OK,"gzip initialization failed");
  z.next_in=reinterpret_cast<Bytef*>(const_cast<char*>(input.constData()));z.avail_in=static_cast<uInt>(input.size());
  QByteArray out;int rc;char block[16384];
  do{z.next_out=reinterpret_cast<Bytef*>(block);z.avail_out=sizeof block;rc=inflate(&z,Z_NO_FLUSH);if(rc!=Z_OK&&rc!=Z_STREAM_END){inflateEnd(&z);throw std::runtime_error("Invalid gzip");}out.append(block,sizeof block-z.avail_out);if(out.size()>maxBytes){inflateEnd(&z);throw std::runtime_error("Ink too large");}}while(rc!=Z_STREAM_END);
  const bool exact=z.avail_in==0;inflateEnd(&z);require(exact,"Trailing gzip bytes");return out;
}
}
QString Wire::hash(const QByteArray &bytes){return QString::fromLatin1(QCryptographicHash::hash(bytes,QCryptographicHash::Sha256).toHex());}
bool Wire::validId(const QString &v){return QRegularExpression("^[-A-Za-z0-9_]{1,80}$").match(v).hasMatch();}
QString Wire::uuid(){return QUuid::createUuid().toString(QUuid::WithoutBraces);}
QString Wire::physical(const QString &path,const QString &digest){
  require(digestOk(digest)&&path.toUtf8().size()<=135,"Invalid path/hash");
  auto parts=path.split('/');for(auto &p:parts)require(p!="."&&p!=".."&&QRegularExpression("^[-A-Za-z0-9_.]+$").match(p).hasMatch(),"Unsafe path");
  return "wk1-"+QString::fromLatin1(path.toUtf8().toBase64(QByteArray::Base64UrlEncoding|QByteArray::OmitTrailingEquals))+"-"+digest;
}
QStringList Wire::parsePhysical(const QString &name){
  auto m=QRegularExpression("^wk1-([A-Za-z0-9_-]+)-([a-f0-9]{64})$").match(name);if(!m.hasMatch())return {};
  auto path=QString::fromUtf8(QByteArray::fromBase64(m.captured(1).toLatin1(),QByteArray::Base64UrlEncoding));
  try{if(physical(path,m.captured(2))==name)return {path,m.captured(2)};}catch(...){}return {};
}
QByteArray Wire::encode(const QJsonArray &ops){
  require(ops.size()<=maxOps,"Too many operations");QByteArray raw;put32(raw,ops.size());
  for(auto val:ops){auto o=val.toObject();validate(o);QJsonArray pts;
    if(o["kind"]=="add"){auto s=o.take("stroke").toObject();pts=s["points"].toArray();for(auto key:{"tool","color","width","nonHandwriting"})if(s.contains(key))o[key]=s[key];}
    auto meta=QJsonDocument(o).toJson(QJsonDocument::Compact);require(raw.size()+8+meta.size()+24*pts.size()<=maxBytes,"Ink exceeds limit");put32(raw,meta.size());put32(raw,pts.size());raw+=meta;
    for(auto val:pts){auto p=val.toObject();for(auto k:{"x","y","pressure"})put64(raw,p[k].toDouble());}
  }
  QByteArray out("WINK\1\0",6);return out+raw;
}
QJsonArray Wire::decode(const QByteArray &b){
  require(b.size()>=10&&b.size()<=maxBytes+6&&b.left(5)==QByteArray("WINK\1",5)&&(b[5]==0||b[5]==1),"Invalid ink envelope");
  QByteArray raw=b[5]?inflateGzip(b.mid(6)):b.mid(6);qsizetype off=0;
  auto need=[&](qsizetype n){require(n>=0&&n<=raw.size()-off,"Truncated ink");};
  auto get32=[&](){need(4);auto x=qFromLittleEndian<quint32>(raw.constData()+off);off+=4;return x;};
  auto getDouble=[&](){need(8);auto x=qFromLittleEndian<quint64>(raw.constData()+off);off+=8;double v;std::memcpy(&v,&x,8);return v;};
  auto n=get32();require(n<=maxOps,"Too many operations");QJsonArray ops;
  for(quint32 i=0;i<n;i++){auto len=get32(),points=get32();require(points<=maxPoints,"Too many points");need(qsizetype(len)+24*points);QJsonParseError err;auto json=QJsonDocument::fromJson(raw.mid(off,len),&err);off+=len;require(err.error==QJsonParseError::NoError&&json.isObject(),"Invalid ink metadata");auto o=json.object();
    if(o["kind"]=="add"){QJsonObject s{{"id",o["id"]}};for(auto k:{"tool","color","width","nonHandwriting"})if(o.contains(k))s[k]=o.take(k);QJsonArray pts;for(quint32 j=0;j<points;j++){double x=getDouble(),y=getDouble(),p=getDouble();pts.append(QJsonObject{{"x",x},{"y",y},{"pressure",p}});}s["points"]=pts;o["stroke"]=s;}else require(points==0,"Erase has points");
    validate(o);ops.append(o);
  }
  require(off==raw.size(),"Trailing ink bytes");return ops;
}
QJsonArray Wire::materialize(const QJsonArray &ops){
  QMap<QString,QJsonObject> seen;QSet<QString> gone;QList<QJsonObject> add;
  for(auto val:ops){auto o=val.toObject();validate(o);auto id=o["id"].toString();if(seen.contains(id)){require(seen[id]==o,"Conflicting operation ID");continue;}seen[id]=o;if(o["kind"]=="erase"){for(auto t:o["targets"].toArray())gone.insert(t.toString());}else add.append(o);}
  std::sort(add.begin(),add.end(),[](auto a,auto b){return a["time"].toDouble()!=b["time"].toDouble()?a["time"].toDouble()<b["time"].toDouble():a["id"].toString()<b["id"].toString();});
  QJsonArray out;for(auto o:add)if(!gone.contains(o["id"].toString()))out.append(o["stroke"]);return out;
}
