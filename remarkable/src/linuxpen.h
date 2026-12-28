#pragma once
#include "penmodel.h"
#include <QObject>
#include <QSocketNotifier>
#include <QQuickWindow>
#include <QPointF>
#include <memory>
class LinuxPen : public QObject {
 Q_OBJECT
 Q_PROPERTY(bool available READ available NOTIFY changed)
 Q_PROPERTY(bool inProximity READ inProximity NOTIFY proximityChanged)
 Q_PROPERTY(bool calibrated READ calibrated NOTIFY changed)
 Q_PROPERTY(int calibrationStep READ calibrationStep NOTIFY changed)
 Q_PROPERTY(QString status READ status NOTIFY changed)
public:
 explicit LinuxPen(const QString &configurationDir,QObject *parent=nullptr);
 ~LinuxPen()override;
 bool available()const{return fd_>=0;}
 bool inProximity()const{return proximity_;}
 bool calibrated()const{return transform_.valid();}
 int calibrationStep()const{return samples_.size();}
 QString status()const{return status_;}
 Q_INVOKABLE void beginCalibration();
 Q_INVOKABLE void attachWindow(QQuickWindow *window);
 Q_INVOKABLE void mouseInApp(QQuickWindow *window,const QPointF &normalized,int phase);
signals:
 void changed();
 void proximityChanged();
 void penPressed(QPointF normalized,double pressure,bool eraser,double tilt=0);
 void penMoved(QPointF normalized,double pressure,double tilt=0);
 void penReleased();
 void penCancelled();
protected:
 bool eventFilter(QObject *object,QEvent *event)override;
private:
 QString config_,deviceKey_,status_;int fd_=-1;std::unique_ptr<PenModel> model_;QSocketNotifier *notifier_=nullptr;
 PenCalibration transform_;QVector<QPointF> samples_;QPointF sample_;bool sampleActive_=false;
 bool contact_=false,mouseDown_=false,proximity_=false,suppressTouch_=false;QQuickWindow *window_=nullptr;
 void setProximity(bool value);void discover();void readEvents();void load();void save();
};
