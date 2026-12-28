#include "graphite.h"
#include <QPainter>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <numeric>
#include <stdexcept>
namespace {
constexpr int tile=256;constexpr double toothUnits=1400,rough=.5,darkest=.9;
double clamp(double v){return v<0?0:v>1?1:v;}
double value(const QVariantMap &p,const char *k){return p.value(QLatin1String(k)).toDouble();}
struct Touch{double dark,core;};
Touch touchOf(const QVariantMap &p){const double t=Graphite::lean(p),press=value(p,"pressure");return {clamp(.4+.58*press-t*(.1+.12*press)),(.12+.42*press)*(1-.35*t)};}
/** The paper: heights from 0 to 255, each as frequent as the next, that repeat without a seam. */
const std::vector<uchar> &paperTooth(){
 static const std::vector<uchar> tooth=[]{
  const int n=tile;const auto at=[n](int x,int y){return ((y+n)%n)*n+(x+n)%n;};using Heights=std::vector<int64_t>;Heights v(n*n);int32_t seed=0x1f3d5b79;
  for(auto &h:v){auto u=uint32_t(seed);u^=u<<13;u^=u>>17;u^=u<<5;seed=int32_t(u);h=u&1023;}
  const auto soften=[&](const Heights &from,int step){Heights out(n*n);for(int y=0;y<n;y++)for(int x=0;x<n;x++)out[at(x,y)]=4*from[at(x,y)]+2*(from[at(x-step,y)]+from[at(x+step,y)]+from[at(x,y-step)]+from[at(x,y+step)])+from[at(x-step,y-step)]+from[at(x+step,y-step)]+from[at(x-step,y+step)]+from[at(x+step,y+step)];return out;};
  const auto fine=soften(v,1),broad=soften(soften(fine,2),3);std::vector<int> order(n*n);std::iota(order.begin(),order.end(),0);
  std::stable_sort(order.begin(),order.end(),[&](int a,int b){return fine[a]*256*3+broad[a]<fine[b]*256*3+broad[b];});
  std::vector<uchar> out(n*n);for(int i=0;i<n*n;i++)out[order[i]]=uchar(i>>8);return out;}();
 return tooth;
}
const std::vector<uchar> &shades(){
 static const std::vector<uchar> all=[]{std::vector<uchar> out(65536);for(int d=0;d<256;d++)for(int g=0;g<256;g++){const double D=d/255.;out[d<<8|g]=uchar(std::floor(255*darkest*clamp(D+2*rough*(g/255.-.5)*D*(1-D))+.5));}return out;}();
 return all;
}
}
double Graphite::lean(const QVariantMap &p){const double t=clamp((value(p,"tilt")-30)/65);return t*t*(3-2*t);}
double Graphite::width(const QVariantMap &p){const double press=value(p,"pressure");return .45+.8*press+lean(p)*(2.8+2*press);}
QSize Graphite::pdfPage(QSizeF size){const double k=1700/qMax(1.,qMin(size.width(),size.height()));return {qRound(size.width()*k),qRound(size.height()*k)};}
namespace Graphite {
Line::Line(double strokeWidth,QSize page,const QColor &color):page_(page),unit_(strokeWidth*qMin(page.width(),page.height())),color_(color){}
Line::Sample Line::sample(const QVariantMap &p)const{const auto t=touchOf(p);return {value(p,"x")*page_.width(),value(p,"y")*page_.height(),std::max(.5,unit_*Graphite::width(p))/2+.5,t.dark*255,t.core};}
bool Line::reach(const std::vector<Sample> &samples,int spare){
 double a=INFINITY,b=INFINITY,c=-INFINITY,d=-INFINITY;if(!box_.isEmpty()){a=box_.left();b=box_.top();c=box_.left()+box_.width();d=box_.top()+box_.height();}
 for(const auto &s:samples){if(s.x-s.r<a)a=s.x-s.r-spare;if(s.y-s.r<b)b=s.y-s.r-spare;if(s.x+s.r>c)c=s.x+s.r+spare;if(s.y+s.r>d)d=s.y+s.r+spare;}
 const int left=std::max(0,int(std::floor(a))),top=std::max(0,int(std::floor(b))),right=std::min(page_.width(),int(std::ceil(c))),bottom=std::min(page_.height(),int(std::ceil(d)));
 if(right<=left||bottom<=top)return false;const QRect next(left,top,right-left,bottom-top);if(next==box_)return true;
 std::vector<uchar> dark(size_t(next.width())*next.height());QImage image(next.size(),QImage::Format_ARGB32_Premultiplied);if(image.isNull())throw std::runtime_error("Not enough memory to draw");image.fill(Qt::transparent);
 if(!box_.isEmpty()){
  const auto off=box_.topLeft()-next.topLeft();for(int y=0;y<box_.height();y++){std::copy_n(dark_.data()+size_t(y)*box_.width(),box_.width(),dark.data()+size_t(y+off.y())*next.width()+off.x());std::copy_n(reinterpret_cast<const QRgb*>(image_.constScanLine(y)),box_.width(),reinterpret_cast<QRgb*>(image.scanLine(y+off.y()))+off.x());}
 }
 box_=next;dark_=std::move(dark);image_=std::move(image);return true;
}
QRect Line::add(const QVariantList &points,int spare){
 std::vector<Sample> fresh;bool begun=begun_;Sample last=last_;
 for(;taken_<points.size();taken_++){
  const auto s=sample(points[taken_].toMap());
  // A sample on top of the last one adds nothing to see.
  if(begun&&std::hypot(s.x-last.x,s.y-last.y)<std::max(.3,.12*std::min(s.r,last.r))&&std::abs(s.r-last.r)<.08*last.r&&std::abs(s.dark-last.dark)<6)continue;
  fresh.push_back(s);last=s;begun=true;
 }
 if(fresh.empty()||!reach(fresh,spare))return {};
 QRect changed;for(const auto &s:fresh){changed|=touch(begun_?last_:s,s);last_=s;begun_=true;}
 if(!changed.isEmpty())shade(changed);return changed;
}
QRect Line::touch(const Sample &a,const Sample &b){
 const int w=box_.width(),x0=std::max(box_.left(),int(std::floor(std::min(a.x-a.r,b.x-b.r)))),y0=std::max(box_.top(),int(std::floor(std::min(a.y-a.r,b.y-b.r)))),x1=std::min(box_.left()+w,int(std::ceil(std::max(a.x+a.r,b.x+b.r)))),y1=std::min(box_.top()+box_.height(),int(std::ceil(std::max(a.y+a.r,b.y+b.r))));if(x1<=x0||y1<=y0)return {};
 const double dx=b.x-a.x,dy=b.y-a.y,span=dx*dx+dy*dy,most=std::max(a.r,b.r);
 for(int y=y0;y<y1;y++){
  const double py=y+.5-a.y;auto *cell=dark_.data()+size_t(y-box_.top())*w+(x0-box_.left());
  for(int x=x0;x<x1;x++,cell++){
   const double px=x+.5-a.x;double t=span!=0?(px*dx+py*dy)/span:0;t=t<0?0:t>1?1:t;const double ex=px-t*dx,ey=py-t*dy,far=ex*ex+ey*ey;if(far>=most*most)continue;
   const double r=a.r+t*(b.r-a.r),q=std::sqrt(far)/r;if(q>=1)continue;const double core=a.core+t*(b.core-a.core);double d=a.dark+t*(b.dark-a.dark);if(q>core){const double f=(q-core)/(1-core);d*=1-f*f*(3-2*f);}
   if(d>*cell)*cell=uchar(d+.5);
  }
 }
 return {x0,y0,x1-x0,y1-y0};
}
void Line::shade(const QRect &part){
 // The grain belongs to the page, not to the line.
 const auto &grain=paperTooth();const auto &shade=shades();const double k=toothUnits/qMin(page_.width(),page_.height());const int n=part.width(),w=box_.width();
 std::vector<int> col(n),next(n);std::vector<double> mix(n);for(int i=0;i<n;i++){const double u=(part.left()+i+.5)*k,f=std::floor(u);col[i]=int(f)&255;next[i]=(int(f)+1)&255;mix[i]=u-f;}
 const int red=color_.red(),green=color_.green(),blue=color_.blue();
 for(int y=part.top();y<part.top()+part.height();y++){
  const double v=(y+.5)*k,f=std::floor(v),g=v-f;const int rowA=(int(f)&255)<<8,rowB=((int(f)+1)&255)<<8;
  const auto *cell=dark_.data()+size_t(y-box_.top())*w+(part.left()-box_.left());auto *out=reinterpret_cast<QRgb*>(image_.scanLine(y-box_.top()))+(part.left()-box_.left());
  for(int x=0;x<n;x++,cell++,out++){
   if(!*cell)continue;const double m=mix[x],p=grain[rowA|col[x]],q=grain[rowB|col[x]],up=p+m*(grain[rowA|next[x]]-p),low=q+m*(grain[rowB|next[x]]-q);
   *out=qPremultiply(qRgba(red,green,blue,shade[int(*cell)<<8|int(up+g*(low-up)+.5)]));
  }
 }
}
}
