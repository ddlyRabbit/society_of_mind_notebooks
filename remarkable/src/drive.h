#pragma once
#include <QObject>
#include <QThread>
#include <QAtomicInt>
#include <QTimer>
#include <QJsonObject>
class Workspace;
class Drive : public QObject {
 Q_OBJECT
 Q_PROPERTY(bool configured READ configured CONSTANT)
 Q_PROPERTY(bool busy READ busy NOTIFY changed)
 Q_PROPERTY(bool connected READ connected NOTIFY changed)
 Q_PROPERTY(QString status READ status NOTIFY changed)
 Q_PROPERTY(QString code READ code NOTIFY changed)
 Q_PROPERTY(QString verificationUrl READ verificationUrl NOTIFY changed)
public:
 Drive(Workspace *,const QString &base,QObject *parent=nullptr);
 ~Drive();
 bool configured()const{return !clientId_.isEmpty()&&!clientSecret_.isEmpty();}
 bool busy()const{return worker_;}
 bool connected()const{return !account_.isEmpty();}
 QString status()const{return status_;}
 QString code()const{return code_;}
 QString verificationUrl()const{return url_;}
 Q_INVOKABLE void connectDrive();
 Q_INVOKABLE void sync();
 Q_INVOKABLE void cancelSync();
 Q_INVOKABLE void disconnectDrive();
 Q_INVOKABLE void downloadPdf(const QString &id);
signals: void changed();
private:
 Workspace *workspace_; QString base_,clientId_,clientSecret_,status_,code_,url_,account_,rootId_,access_,refresh_;
 QThread *worker_=nullptr;QAtomicInt cancelled_=0;bool disconnectPending_=false;
 QTimer timer_;QString lastActive_;quint64 generation_=0; qint64 expiry_=0;
 void remember(const QString &refresh);
 void signOut(const QString &reason);
 bool saved_=false;
 QString signOutReason_;
 void start(bool signIn,const QString &requestedPdf={}); void finish();
};
