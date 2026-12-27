export const finalizedMeetingEligible=session=>session?.state==='stopped'||session?.state==='interrupted'&&session.processing?.partialAccepted===true;
