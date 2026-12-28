#include "penmodel.h"
#include <cmath>
#include <algorithm>
PenModel::PenModel(int xMin,int xMax,int yMin,int yMax,int pMin,int pMax):minX(xMin),maxX(xMax),minY(yMin),maxY(yMax),minP(pMin),maxP(pMax){}
// Some digitizers report signed values, others use an offset midpoint.
// Normalize each side independently and ignore unsupported axes.
void PenModel::TiltAxis::update(int raw){
 if(high<=low){value=0;return;}
 const double center=low<0&&high>0?0.:(double(low)+high)*.5;
 value=std::clamp((raw-center)/(raw>=center?high-center:center-low),-1.,1.);
}
void PenModel::setTiltAxis(int code,int minimum,int maximum,int initial){
 if(code!=ABS_TILT_X&&code!=ABS_TILT_Y)return;
 auto &axis=code==ABS_TILT_X?tiltX:tiltY;
 axis={minimum,maximum,0};axis.update(initial);
}
void PenModel::reset(){tiltX.value=tiltY.value=0;penPresent=false;touching=false;previous=false;eraser=false;hasX=false;hasY=false;changed=false;desynced=false;p=0;}
PenFrame PenModel::handle(const input_event &ev){
 if(ev.type==EV_SYN&&ev.code==SYN_DROPPED){reset();desynced=true;return {PenFrame::Cancel};}
 // A dropped kernel frame must not synthesize a fresh stroke midway through
 // an existing touch. Wait for the next explicit release or tool-out.
 if(desynced){if(ev.type==EV_KEY&&((ev.code==BTN_TOUCH&&!ev.value)||(ev.code==BTN_TOOL_PEN&&!ev.value)||(ev.code==BTN_TOOL_RUBBER&&!ev.value)))desynced=false;return {};}
 if(ev.type==EV_ABS){
  if(ev.code==ABS_X){x=ev.value;hasX=true;changed=true;}
  else if(ev.code==ABS_Y){y=ev.value;hasY=true;changed=true;}
  else if(ev.code==ABS_TILT_X){tiltX.update(ev.value);changed=true;}
  else if(ev.code==ABS_TILT_Y){tiltY.update(ev.value);changed=true;}
  else if(ev.code==ABS_PRESSURE){p=ev.value;changed=true;}
 }else if(ev.type==EV_KEY){
  if(ev.code==BTN_TOOL_PEN){penPresent=ev.value!=0;changed=true;}
  if(ev.code==BTN_TOUCH){touching=ev.value!=0;changed=true;}
  if(ev.code==BTN_TOOL_RUBBER){eraser=ev.value!=0;changed=true;}
  if((ev.code==BTN_TOOL_PEN||ev.code==BTN_TOOL_RUBBER)&&!ev.value){touching=false;changed=true;}
 }
 if(ev.type!=EV_SYN||ev.code!=SYN_REPORT)return {};
 if(!hasX||!hasY||maxX<=minX||maxY<=minY||maxP<=minP)return {};
 auto normalize=[](int v,int lo,int hi){return std::clamp((double(v)-lo)/(double(hi)-lo),0.,1.);};
 PenFrame f{PenFrame::None,{normalize(x,minX,maxX),normalize(y,minY,maxY)},normalize(p,minP,maxP),eraser};
 // Magnitude is invariant under the tablet's axis swaps and rotations.
 f.tilt=eraser?0.:std::min(1.,std::hypot(tiltX.value,tiltY.value));
 if(touching&&!previous)f.phase=PenFrame::Press;
 else if(touching&&changed)f.phase=PenFrame::Move;
 else if(!touching&&previous)f.phase=PenFrame::Release;
 previous=touching;changed=false;return f;
}
bool PenCalibration::fit(const QVector<QPointF> &raw,const QVector<QPointF> &display){
 valid_=false;if(raw.size()!=4||display.size()!=4)return false;
 auto x=raw[1]-raw[0],y=raw[2]-raw[0],u=display[1]-display[0],v=display[2]-display[0];
 const double det=x.x()*y.y()-x.y()*y.x();if(!std::isfinite(det)||std::abs(det)<.05)return false;
 a=(u.x()*y.y()-v.x()*x.y())/det;b=(x.x()*v.x()-y.x()*u.x())/det;c=display[0].x()-a*raw[0].x()-b*raw[0].y();
 d=(u.y()*y.y()-v.y()*x.y())/det;e=(x.x()*v.y()-y.x()*u.y())/det;f=display[0].y()-d*raw[0].x()-e*raw[0].y();
 auto mapped=map(raw[3]);auto error=mapped-display[3];if(std::hypot(error.x(),error.y())>.055)return false;
 if(std::hypot(a,b)<.4||std::hypot(d,e)<.4||std::hypot(a,b)>3||std::hypot(d,e)>3)return false;
 valid_=true;return true;
}
QPointF PenCalibration::map(QPointF r)const{return {a*r.x()+b*r.y()+c,d*r.x()+e*r.y()+f};}
QJsonArray PenCalibration::values()const{return {a,b,c,d,e,f};}
bool PenCalibration::load(const QJsonArray &j){
 valid_=false;if(j.size()!=6)return false;
 for(auto v:j)if(!v.isDouble()||!std::isfinite(v.toDouble())||std::abs(v.toDouble())>4)return false;
 a=j[0].toDouble();b=j[1].toDouble();c=j[2].toDouble();d=j[3].toDouble();e=j[4].toDouble();f=j[5].toDouble();
 if(std::abs(a*e-b*d)<.1||std::hypot(a,b)<.4||std::hypot(d,e)<.4||std::hypot(a,b)>3||std::hypot(d,e)>3)return false;
 valid_=true;return true;
}
