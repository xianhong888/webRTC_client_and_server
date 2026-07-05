const socket = require('socket.io')
const http = require('http')

const server = http.createServer()
const io = socket(server, {
    cors: {
        origin: '*'   //配置跨域
    }
});

io.on('connection', sock => {
    console.log('连接成功...');
    // 向客户端发送连接成功的消息
    sock.emit('connectionSuccess')
    sock.on('joinRoom', (roomId) => {
        // 加入房间
        sock.join(roomId)
    })

    //  sock.to 只转发给房间里的其他人，不回发给发送者自己
    sock.on('callRemote', (roomId) => {
        // 在房间里广播视频发起
        sock.to(roomId).emit('callRemote')
    })
    sock.on('acceptCall', (roomId) => {
        // 在房间里广播接收视频
        sock.to(roomId).emit('acceptCall')
    })
    sock.on('sendOffer', ({ offer, roomId }) => {
        sock.to(roomId).emit('sendOffer', { offer, roomId })
    })

    sock.on('sendAnswer', ({ answer, roomId }) => {
        sock.to(roomId).emit('sendAnswer', { answer, roomId })
    })

    sock.on('sendCandidate', ({ candidate, roomId }) => {
        sock.to(roomId).emit('sendCandidate', { candidate, roomId })
    })
    // 挂断视频
    sock.on('hangUp', (roomId) => {
        sock.to(roomId).emit('hangUp',roomId)
    })

})


server.listen(3000, () => {
    console.log('服务器启动成功');
})