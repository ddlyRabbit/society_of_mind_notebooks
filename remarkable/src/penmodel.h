#pragma once
#include <QPointF>
#include <QVector>
#include <QJsonArray>
#include <QJsonObject>
#include <linux/input.h>
// Pure, device-independent pen state and calibration. No device access here.
struct PenFrame {
 enum Phase {None,Press,Move,Release,Cancel}; Phase phase=None;
 QPointF raw; double pressure=0; bool eraser=false; double tilt=0;
};
class PenModel {
public:
 PenModel(int xMin,int xMax,int yMin,int yMax,int pMin,int pMax);
 void setTiltAxis(int code,int minimum,int maximum,int initial=0);
 PenFrame handle(const input_event &event);
 void reset();
 bool inProximity()const{return penPresent||eraser||touching;}
private:
 struct TiltAxis {int low=0,high=0; double value=0; void update(int raw);};
 TiltAxis tiltX,tiltY;
 int minX,maxX,minY,maxY,minP,maxP,x=0,y=0,p=0;
 bool penPresent=false,touching=false,previous=false,eraser=false,hasX=false,hasY=false,changed=false,desynced=false;
};
class PenCalibration {
public:
 // Three non-collinear samples fit an affine map; a fourth validates it.
 bool fit(const QVector<QPointF> &raw,const QVector<QPointF> &display);
 QPointF map(QPointF raw)const;
 bool valid()const{return valid_;}
 QJsonArray values()const;
 bool load(const QJsonArray &values);
private:
 double a=1,b=0,c=0,d=0,e=1,f=0;bool valid_=false;
};
