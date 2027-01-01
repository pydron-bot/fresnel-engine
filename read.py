import sys, json, subprocess, numpy as np, mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
v, out = sys.argv[1:3]
W, H = 1280, 720
raw = subprocess.run(['ffmpeg','-v','error','-i',v,'-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout
fr = np.frombuffer(raw, np.uint8).reshape(-1,H,W,3)
det = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path='pose_landmarker_heavy.task'), running_mode=vision.RunningMode.VIDEO, num_poses=4, min_pose_detection_confidence=.4))
R=[]
for i,f in enumerate(fr):
    r = det.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(f)), int(i*1000/24))
    R.append([dict(p=[[l.x,l.y,l.z,l.visibility] for l in a], w=[[l.x,l.y,l.z,l.visibility] for l in b]) for a,b in zip(r.pose_landmarks, r.pose_world_landmarks)])
json.dump(R, open(out,'w'))
print(len(fr), 'frames; people per frame:', [len(x) for x in R[::12]])
