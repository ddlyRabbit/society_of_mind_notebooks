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
 Q_PROPERTY(bool calibrated READ calibrated NOTIFY changed)
 Q_PROPERTY(int calibrationStep READ calibrationStep NOTIFY changed)
 Q_PROPERTY(QString status READ status NOTIFY changed)
public:
 explicit LinuxPen(const QString &configurationDir,QObject *parent=nullptr);
 ~LinuxPen()override;
 bool available()const{return fd_>=0;}
 bool calibrated()const{return transform_.valid();}
 int calibrationStep()const{return samples_.size();}
 QString status()const{return status_;}
 Q_INVOKABLE void beginCalibration();
 Q_INVOKABLE void attachWindow(QQuickWindow *window);
 Q_INVOKABLE void mouseInApp(QQuickWindow *window,const QPointF &normalized,int phase);
signals:
 void changed();
 void penPressed(QPointF normalized,double pressure,bool eraser);
 void penMoved(QPointF normalized,double pressure);
 void penReleased();
 void penCancelled();
private:
 QString config_,deviceKey_,status_;int fd_=-1;std::unique_ptr<PenModel> model_;QSocketNotifier *notifier_=nullptr;
 PenCalibration transform_;QVector<QPointF> samples_;QPointF sample_;bool sampleActive_=false;
 bool contact_=false,mouseDown_=false;QQuickWindow *window_=nullptr;
 void discover();void readEvents();void load();void save();
};
