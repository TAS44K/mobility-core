import subprocess as sp,time,re,xml.etree.ElementTree as et,os
def adb(*a):
 return sp.check_output(['adb',*map(str,a)],timeout=35)
def shell(*a):return adb('shell',*a).decode()
pkg='com.trotxi.trotxi_driver'
def shot(n):
 open(os.environ['RUNNER_TEMP']+'/screens/'+n+'.png','wb').write(adb('exec-out','screencap','-p'))
def tap(label,screen):
 for i in range(5):
  time.sleep(1.5)
  try:
   shell('uiautomator','dump','/sdcard/view.xml')
   nodes=et.fromstring(shell('cat','/sdcard/view.xml')).iter()
   labels={}
   for node in nodes:
    a=node.attrib
    s=(a.get('text') or a.get('content-desc') or '').strip()
    if s:labels[s]=a['bounds']
   print(screen, list(labels)[:24],flush=True)
   for s,b in labels.items():
    if s.lower()==label.lower():
     shot(screen)
     x,y,u,v=map(int,re.findall(r'\d+',b))
     shell('input','tap',(x+u)//2,(y+v)//2)
     return
  except Exception as e:print(str(e))
 shot('failure-'+screen)
 raise Exception('Missing '+label)
def assertGrant(name):
 assert 'android.permission.'+name+': granted=true' in shell('dumpsys','package',pkg),name
 print('Confirmed Android grant',name)
shell('wm','size','1080x2600')
shell('wm','density','360')
shell('cmd','location','set-location-enabled','true')
shell('am','start','-W','-n',pkg+'/.MainActivity')
time.sleep(5)
tap('Start setup','01-start')
tap('Allow location access','02-gps-on')
tap('Continue','03-disclosure')
tap('While using the app','04-location')
time.sleep(2)
assertGrant('ACCESS_FINE_LOCATION')
tap('Allow camera','05-camera')
tap('While using the app','06-camera-dialog')
time.sleep(2)
assertGrant('CAMERA')
tap('Allow notifications','07-notifications')
tap('Allow','08-notification-dialog')
time.sleep(2)
assertGrant('POST_NOTIFICATIONS')
shot('09-ready')
shell('am','force-stop',pkg)
shell('cmd','location','set-location-enabled','false')
shell('am','start','-W','-n',pkg+'/.MainActivity')
time.sleep(3)
tap('Start setup','10-reopen')
tap('Turn on location services','11-services-off')
time.sleep(2)
shot('12-android-settings')
assert 'com.android.settings' in shell('dumpsys','activity','top')
print('Android location settings opened')
