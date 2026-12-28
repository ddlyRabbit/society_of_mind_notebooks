#include "penmodel.h"
#include <cmath>
#include <iostream>
namespace {input_event event(int type,int code,int value){input_event e{};e.type=type;e.code=code;e.value=value;return e;}}
int main(){
 PenModel model(10,1010,20,2020,100,4100);
 auto syn=[&]{return model.handle(event(EV_SYN,SYN_REPORT,0));};
 model.handle(event(EV_KEY,BTN_TOOL_PEN,1));if(!model.inProximity())return 12;
 model.handle(event(EV_KEY,BTN_TOOL_PEN,0));if(model.inProximity())return 13;
 model.handle(event(EV_ABS,ABS_X,510));model.handle(event(EV_ABS,ABS_Y,1020));model.handle(event(EV_ABS,ABS_PRESSURE,2100));model.handle(event(EV_KEY,BTN_TOUCH,1));auto press=syn();
 if(!model.inProximity()||press.phase!=PenFrame::Press||press.raw!=QPointF(.5,.5)||press.pressure!=.5)return 1;
 if(syn().phase!=PenFrame::None)return 2;
 model.handle(event(EV_ABS,ABS_X,610));if(syn().phase!=PenFrame::Move)return 3;
 model.handle(event(EV_KEY,BTN_TOUCH,0));if(syn().phase!=PenFrame::Release||model.inProximity())return 4;
 model.handle(event(EV_KEY,BTN_TOOL_RUBBER,1));model.handle(event(EV_KEY,BTN_TOUCH,1));if(!syn().eraser)return 5;
 if(model.handle(event(EV_SYN,SYN_DROPPED,0)).phase!=PenFrame::Cancel||model.inProximity())return 6;
 model.handle(event(EV_ABS,ABS_X,710));if(syn().phase!=PenFrame::None)return 7;
 QVector<QPointF> screen{{.15,.17},{.85,.17},{.15,.83},{.85,.83}};
 // Synthetic swapped/inverted axes, a common hardware orientation difference.
 QVector<QPointF> raw;for(auto p:screen)raw.append({1-p.y(),p.x()});
 PenCalibration c;if(!c.fit(raw,screen)||!c.valid())return 8;
 auto a=c.map({.4,.2});if(std::abs(a.x()-.2)>.001||std::abs(a.y()-.6)>.001)return 9;
 PenCalibration persisted;if(!persisted.load(c.values())||std::abs(persisted.map({.4,.2}).y()-.6)>.001)return 10;
 raw[3]={.5,.5};if(c.fit(raw,screen)||c.valid())return 11;
 // Signed X, offset Y, and lean changing without movement.
 model.reset();
 model.setTiltAxis(ABS_TILT_X,-80,80);
 model.setTiltAxis(ABS_TILT_Y,0,120,60);
 model.handle(event(EV_ABS,ABS_X,510));model.handle(event(EV_ABS,ABS_Y,1020));
 model.handle(event(EV_KEY,BTN_TOUCH,1));if(syn().tilt!=0)return 14;
 model.handle(event(EV_ABS,ABS_TILT_X,-24));model.handle(event(EV_ABS,ABS_TILT_Y,84));
 auto lean=syn();if(lean.phase!=PenFrame::Move||std::abs(lean.tilt-.5)>1e-6)return 15;
 model.handle(event(EV_ABS,ABS_TILT_Y,500));
 model.handle(event(EV_ABS,ABS_PRESSURE,5100));auto full=syn();
 if(full.tilt!=1||full.pressure!=1)return 16;
 model.handle(event(EV_KEY,BTN_TOOL_RUBBER,1));if(syn().tilt!=0)return 17;
 model.reset();model.handle(event(EV_ABS,ABS_X,510));model.handle(event(EV_ABS,ABS_Y,1020));
 if(syn().tilt!=0)return 18;
 std::cout<<"Synthetic evdev frame, pressure, tilt, eraser, lost-frame recovery and four-point rotated calibration passed.\n";return 0;
}
