#pragma once
// Compiled only into the isolated host test, never into the application.
#ifdef SOM_DRIVE_TEST
#include <QString>
#include <QUrl>
#include <QByteArray>
#include <QList>
#include <QPair>
#include <functional>
struct DriveFixtureResponse { int code; QByteArray body,location,range; };
using DriveFixtureTransport=std::function<DriveFixtureResponse(const QUrl&,const QByteArray&,const QByteArray&,const QByteArray&,const QList<QPair<QByteArray,QByteArray>>&)>;
void installDriveFixture(DriveFixtureTransport);
#endif
