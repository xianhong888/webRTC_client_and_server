<script lang="ts" setup>
import { ref, onMounted } from 'vue'
import { io, Socket } from "socket.io-client"

const called = ref<boolean>(false) // 是否是接收方
const caller = ref<boolean>(false) // 是否是发起方
const calling = ref<boolean>(false) // 呼叫中
const communicating = ref<boolean>(false) // 视频通话中
const localVideo = ref<HTMLVideoElement>() // video标签实例，播放本人的视频
const remoteVideo = ref<HTMLVideoElement>() // video标签实例，播放对方的视频

const socket = ref<Socket>()  // 初始化时不连接，等 onMounted 再连接
const roomId = '001'   //房间号

const localStream = ref()
const peer = ref()
// 缓存提前到达的 ICE candidate（在 setRemoteDescription 之前到达的）
const pendingCandidates = ref<{ candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null }[]>([])

onMounted(() => {
  const sock = io('localhost:3000')   //对应服务的端口
  // 连接成功
  sock.on('connectionSuccess', () => {
    console.log('连接服务器成功');
    // 前端发送加入房间号
    sock.emit('joinRoom', roomId)

  })
  sock.on('callRemote', () => {
    if (!caller.value) {  //不是用户A
      // 用户B收到用户A发起视频请求，弹窗显示接听挂断按钮
      called.value = true
      calling.value = true
    }
  })

  // 用户A收到了用户B同意视频请求 → 创建offer
  sock.on('acceptCall', async () => {
    if (caller.value) {
      // 1. 创建RTCPeerConnection,添加本地音频视频流,生成offer,并且通过信令服务器将offer发给用户B
      peer.value = new RTCPeerConnection()
      // 2.添加本地音视频流（addStream 已废弃，改用 addTrack）
      if (localStream.value) {
        localStream.value.getTracks().forEach((track: MediaStreamTrack) => {
          peer.value.addTrack(track, localStream.value)
        })
      }
      // 3.生成offer
      const offer = await peer.value.createOffer()
      console.log('offer', offer);
      // 4.设置本地描述的offer
      await peer.value.setLocalDescription(offer)
      // 5.通过信令服务器将offer发送给用户B
      socket.value?.emit('sendOffer', { offer, roomId })

      // 监听onicecandidate事件获取candidate信息
      peer.value.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
        if (event.candidate) {
          console.log('candidate--A', event.candidate);
          socket.value?.emit('sendCandidate', { candidate: event.candidate, roomId })
        }
      }

      // 接收远端音视频流（ontrack 替代已废弃的 onaddstream）
      peer.value.ontrack = (event: RTCTrackEvent) => {
        console.log('A收到远端流', event.streams[0]);
        if (remoteVideo.value) {
          calling.value = false
          communicating.value = true
          remoteVideo.value.srcObject = event.streams[0]
          remoteVideo.value.play()
        }
      }
    }
  })

  // 用户B收到A的offer → 创建answer并返回
  sock.on('sendOffer', async ({ offer, roomId }) => {
    console.log('收到offer', offer, roomId);
    if (called.value) {
      // 1. 创建自己的RTCPeerConnection
      peer.value = new RTCPeerConnection()
      // 监听onicecandidate事件获取candidate信息
      peer.value.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
        if (event.candidate) {
          console.log('candidate--B', event.candidate);
          socket.value?.emit('sendCandidate', { candidate: event.candidate, roomId })
        }
      }
      // 接收远端音视频流（ontrack 替代已废弃的 onaddstream）
      peer.value.ontrack = (event: RTCTrackEvent) => {
        console.log('B收到远端流', event.streams[0]);
        if (remoteVideo.value) {
          calling.value = false
          communicating.value = true
          remoteVideo.value.srcObject = event.streams[0]
          remoteVideo.value.play().catch(err => {
            console.warn('B-远端视频自动播放被拦截:', err)
          })
        }
      }
      // 2. 添加本地音视频流
      const stream = await getLocalStream()
      if (!stream) return
      stream.getTracks().forEach(track => {
        peer.value.addTrack(track, stream)
      })
      // 3.设置远端描述信息
      if (!offer || !offer.type || !offer.sdp) {
        console.error('收到的 offer 无效:', offer)
        return
      }
      await peer.value.setRemoteDescription(new RTCSessionDescription(offer))
      // 消费之前缓存的 ICE candidate
      for (const c of pendingCandidates.value) {
        try { await peer.value.addIceCandidate(c) } catch (err) {
          console.error('添加 ICE candidate 失败:', err)
        }
      }
      pendingCandidates.value = []

      const answer = await peer.value.createAnswer()
      console.log('回答', answer);
      await peer.value.setLocalDescription(answer)
      // 4.通过信令服务器发送给用户A
      socket.value?.emit('sendAnswer', { answer, roomId })


    }
  })

  // 用户A收到用户B的answer,设置远端描述信息
  sock.on('sendAnswer', async ({ answer }) => {
    console.log('收到answer', answer);
    await peer.value.setRemoteDescription(answer)
    // 消费之前缓存的 ICE candidate
    for (const c of pendingCandidates.value) {
      try { await peer.value.addIceCandidate(c) } catch (err) {
        console.error('添加 ICE candidate 失败:', err)
      }
    }
    pendingCandidates.value = []

  })

  // 收到对方的 ICE candidate
  sock.on('sendCandidate', async ({ candidate }) => {
    console.log('收到candidate', candidate)
    // 如果 remoteDescription 还没设置，先缓存起来
    if (!peer.value?.remoteDescription) {
      pendingCandidates.value.push(candidate)
      return
    }
    try {
      await peer.value.addIceCandidate(candidate)
    } catch (e) {
      console.error('添加 ICE candidate 失败:', e)
    }
  })

  sock.on('hangUp', () => {
    console.log('收到挂断信号');
    cleanup()
  })
  socket.value = sock
})

const cleanup = () => {
  // 1. 关闭 RTCPeerConnection
  if (peer.value) {
    peer.value.onicecandidate = null
    peer.value.ontrack = null
    peer.value.close()
    peer.value = null
  }
  // 2. 停止本地音视频轨道（关闭摄像头/麦克风占用）
  if (localStream.value) {
    localStream.value.getTracks().forEach((track: MediaStreamTrack) => track.stop())
    localStream.value = null
  }
  //  3. 清空两个 video 画面
  if (localVideo.value) {
    localVideo.value.srcObject = null
  }
  if (remoteVideo.value) {
    remoteVideo.value.srcObject = null
  }
  // 4. 清掉缓存的 candidate
  pendingCandidates.value = []
  // 5.重置所有状态标志，回到初始界面
  called.value = false
  caller.value = false
  calling.value = false
  communicating.value = false
}

// 获取本地音视频流
const getLocalStream = async (): Promise<MediaStream | null> => {
  try {
    // 检查浏览器是否支持 mediaDevices API
    if (!navigator.mediaDevices?.getUserMedia) {
      alert('当前浏览器不支持音视频采集')
      return null
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: true,
    })

    localStream.value = stream

    // 绑定到 video 标签播放本地画面
    if (localVideo.value) {
      localVideo.value.srcObject = stream
      localVideo.value.play()
    }

    return stream
  } catch (error: unknown) {
    console.error('获取本地音视频流失败:', error)

    // 根据错误类型给出中文提示
    const err = error as DOMException
    if (err.name === 'NotAllowedError') {
      alert('请授权摄像头和麦克风权限后重试')
    } else if (err.name === 'NotFoundError') {
      alert('未检测到摄像头或麦克风设备')
    } else if (err.name === 'NotReadableError') {
      alert('摄像头或麦克风已被其他应用占用')
    } else {
      alert(`获取本地音视频流失败: ${err.message}`)
    }

    return null
  }
}
// 发起方发起视频请求
const callRemote = async () => {
  console.log('发起视频');
  caller.value = true
  calling.value = true
  await getLocalStream()

  // 通过信令服务器向用户B发起视频请求
  socket.value?.emit('callRemote', roomId)
}

// 接收方同意视频请求
const acceptCall = () => {
  console.log('同意视频邀请');
  called.value = true
  // 通过信令服务器接收用户A发起视频请求
  socket.value?.emit('acceptCall', roomId)
}

// 挂断视频
const hangUp = () => {
  console.log('挂断视频');
  socket.value?.emit('hangUp', roomId)
  // 主动挂断方，也要执行 cleanup，释放资源
  cleanup()
}
</script>

<template>
  <div class="flex items-center flex-col text-center p-12 h-screen">
    <div class="relative h-full mb-4">
      <video ref="localVideo" autoplay playsinline muted class="w-96 h-full bg-gray-200 mb-4 object-cover"></video>
      <video ref="remoteVideo" autoplay playsinline class="w-32 h-48 absolute bottom-0 right-0 object-cover"></video>

      <!-- 发起方呼叫等待弹窗 -->
      <div v-if="caller && calling" class="absolute top-2/3 left-36 flex flex-col items-center">
        <p class="mb-4 text-white">等待对方接听...</p>
        <img @click="hangUp" src="./assets/vite.svg" class="w-16 cursor-pointer" alt="">
      </div>

      <!-- 接收方收到邀请弹窗 -->
      <div class="absolute top-2/3 left-32 flex flex-col items-center">
        <p class="mb-4 text-white" v-if="called && calling">收到视频邀请...</p>
        <p class="mb-4 text-white" v-if="called && communicating">视频中...</p>
        <div class="flex" v-if="called && calling">
          <span class="w-16 cursor-pointer mr-4" @click="hangUp">☠️挂断</span>
          <span class="w-16 cursor-pointer" @click="acceptCall">🎧️接听</span>
        </div>
      </div>
    </div>

    <!-- 底部操作按钮 -->
    <div class="flex gap-2 mb-4">
      <button class="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
        @click="callRemote">发起视频</button>
      <button class="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white" @click="hangUp">挂断视频</button>
    </div>
  </div>
</template>